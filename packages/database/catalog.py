"""Canonical Cosmivo Supabase/PostgreSQL schema, Storage bucket, and Realtime constants."""

from __future__ import annotations

EMBEDDING_DIMENSION = 384

COSMIVO_TABLES = {
    "profiles": "profiles",
    "workspaces": "workspaces",
    "workspace_members": "workspace_members",
    "agents": "agents",
    "agent_versions": "agent_versions",
    "voices": "voices",
    "knowledge_sources": "knowledge_sources",
    "knowledge_chunks": "knowledge_chunks",
    "agent_knowledge_sources": "agent_knowledge_sources",
    "contacts": "contacts",
    "contact_consents": "contact_consents",
    "suppression_entries": "suppression_entries",
    "phone_numbers": "phone_numbers",
    "rate_snapshots": "rate_snapshots",
    "calls": "calls",
    "call_events": "call_events",
    "call_messages": "call_messages",
    "call_transcripts": "call_transcripts",
    "call_outcomes": "call_outcomes",
    "voice_sessions": "voice_sessions",
    "lead_events": "lead_events",
    "campaigns": "campaigns",
    "campaign_contacts": "campaign_contacts",
    "imports": "imports",
    "wallets": "wallets",
    "wallet_ledger": "wallet_ledger",
    "credit_reservations": "credit_reservations",
    "usage_records": "usage_records",
    "payments": "payments",
    "jobs": "jobs",
    "outbox_events": "outbox_events",
    "integrations": "integrations",
    "webhook_deliveries": "webhook_deliveries",
    "api_keys": "api_keys",
    "audit_logs": "audit_logs",
    "idempotency_records": "idempotency_records",
    "demo_requests": "demo_requests",
}

COSMIVO_STORAGE_BUCKETS = {
    "recordings": "cosmivo-recordings",
    "knowledge": "cosmivo-knowledge",
    "imports": "cosmivo-imports",
}

COSMIVO_REALTIME_TABLES = (
    "calls",
    "call_transcripts",
    "call_outcomes",
    "campaigns",
    "jobs",
)


def workspace_storage_path(workspace_id: str, resource_id: str, filename: str) -> str:
    """Build strict workspace-scoped storage path matching storage.objects RLS."""
    safe_name = filename.strip().replace("\\", "/").split("/")[-1] or "asset.bin"
    return f"{workspace_id}/{resource_id}/{safe_name}"
