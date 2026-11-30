from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import Agent, AgentVersion, Contact, LedgerEntry, PhoneNumber, Tenant, Wallet
from app.services.billing import calculate_max_reservation_paise
from app.services.contacts import has_valid_consent, is_phone_suppressed


@dataclass(slots=True)
class DispatchGateOutcome:
    allowed: bool
    reason_code: str | None
    reason_message: str | None
    max_cost_paise: int
    rate_paise_per_minute: int
    from_e164: str | None
    provider_mode: str


def _parse_hhmm(raw: str, default: time) -> time:
    try:
        parts = raw.split(":")
        return time(hour=int(parts[0]), minute=int(parts[1]))
    except Exception:
        return default


def is_within_calling_window(
    *,
    now_utc: datetime,
    timezone_name: str,
    start_hhmm: str,
    end_hhmm: str,
) -> bool:
    local_dt = now_utc.astimezone(ZoneInfo(timezone_name))
    start_t = _parse_hhmm(start_hhmm, time(9, 0))
    end_t = _parse_hhmm(end_hhmm, time(21, 0))
    local_t = local_dt.time()
    if start_t <= end_t:
        return start_t <= local_t <= end_t
    return local_t >= start_t or local_t <= end_t


def evaluate_dispatch_gate(
    db: Session,
    *,
    settings: Settings,
    tenant: Tenant,
    agent_version: AgentVersion,
    contact: Contact,
    now_utc: datetime | None = None,
    bypass_window_check: bool = False,
) -> DispatchGateOutcome:
    """Mandatory Fail-Closed Dispatch Gate (PRD Section 14)."""
    t_settings = tenant.settings or {}
    rate_per_min = int(t_settings.get("rate_paise_per_minute", settings.cosmivo_default_rate_paise_per_min))
    max_duration = int((agent_version.config or {}).get("max_duration_seconds", 300))
    max_cost = calculate_max_reservation_paise(max_duration, rate_per_min)

    def _deny(code: str, msg: str) -> DispatchGateOutcome:
        return DispatchGateOutcome(
            allowed=False,
            reason_code=code,
            reason_message=msg,
            max_cost_paise=max_cost,
            rate_paise_per_minute=rate_per_min,
            from_e164=None,
            provider_mode=settings.cosmivo_telephony_provider,
        )

    # 1. Tenant active
    if tenant.status != "active":
        return _deny("TENANT_SUSPENDED", "Workspace is suspended or pending activation")

    # 2. Verified business identity & permitted use case
    if not t_settings.get("business_verified"):
        return _deny("BUSINESS_NOT_VERIFIED", "Business KYC verification is required prior to outbound dialing")
    if not t_settings.get("permitted_use_case"):
        return _deny("USE_CASE_MISSING", "Permitted calling use case is not configured")

    # 3. Agent not archived
    agent = db.get(Agent, agent_version.agent_id)
    if not agent or agent.status == "archived":
        return _deny("AGENT_ARCHIVED", "AI Employee is archived and cannot place calls")

    # 4. Suppression check (always enforced centrally)
    if is_phone_suppressed(db, tenant_id=tenant.id, phone_e164=contact.phone_e164):
        return _deny("CONTACT_SUPPRESSED", "Contact phone number is suppressed / opted out")

    # 5. Consent evidence check
    if not has_valid_consent(db, tenant_id=tenant.id, contact_id=contact.id):
        return _deny("CONSENT_MISSING_OR_REVOKED", "Valid non-revoked consent evidence is required")

    # 6. Calling time window (TRAI 09:00-21:00 IST default)
    if not bypass_window_check:
        current_utc = now_utc or datetime.now(UTC)
        start_hhmm = str(t_settings.get("calling_window_start", settings.cosmivo_default_calling_window_start))
        end_hhmm = str(t_settings.get("calling_window_end", settings.cosmivo_default_calling_window_end))
        if not is_within_calling_window(
            now_utc=current_utc,
            timezone_name=tenant.timezone or "Asia/Kolkata",
            start_hhmm=start_hhmm,
            end_hhmm=end_hhmm,
        ):
            return _deny(
                "OUTSIDE_CALLING_WINDOW",
                f"Current time is outside allowed calling window ({start_hhmm}-{end_hhmm} {tenant.timezone})",
            )

    # 7. Daily spend limit check
    daily_limit = t_settings.get("daily_spend_limit_paise")
    if daily_limit is not None:
        today_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        spent_today = db.scalar(
            select(func.coalesce(func.sum(LedgerEntry.amount_paise), 0)).where(
                LedgerEntry.tenant_id == tenant.id,
                LedgerEntry.type == "settle",
                LedgerEntry.created_at >= today_start,
            )
        )
        if int(spent_today or 0) + max_cost > int(daily_limit):
            return _deny("DAILY_SPEND_LIMIT_EXCEEDED", "Workspace daily spend limit reached")

    # 8. Wallet balance check
    wallet = db.scalar(
        select(Wallet).where(Wallet.tenant_id == tenant.id, Wallet.currency == "INR")
    )
    if not wallet or wallet.available_paise < max_cost:
        return _deny(
            "INSUFFICIENT_CREDITS",
            f"Wallet needs at least {max_cost} paise available before dialing.",
        )

    # 9. Provider health & channel authorization
    if settings.cosmivo_telephony_provider == "disabled":
        return _deny("TELEPHONY_DISABLED", "Telephony channel is disabled in environment settings")

    if settings.cosmivo_telephony_provider == "exotel":
        if not (
            settings.cosmivo_allow_live_pstn
            and settings.exotel_account_sid
            and settings.exotel_api_key
            and settings.exotel_api_token
        ):
            return _deny(
                "LIVE_PSTN_NOT_APPROVED",
                "Live PSTN requires COSMIVO_ALLOW_LIVE_PSTN=true and approved provider credentials",
            )
        active_num = db.scalar(
            select(PhoneNumber).where(
                PhoneNumber.tenant_id == tenant.id,
                PhoneNumber.status == "active",
            )
        )
        if not active_num:
            return _deny("NO_APPROVED_CALLER_ID", "No active KYC-approved outbound number assigned to workspace")
        from_e164 = active_num.e164
    else:
        from_e164 = settings.exotel_caller_id or "+918000000000"

    return DispatchGateOutcome(
        allowed=True,
        reason_code=None,
        reason_message=None,
        max_cost_paise=max_cost,
        rate_paise_per_minute=rate_per_min,
        from_e164=from_e164,
        provider_mode=settings.cosmivo_telephony_provider,
    )
