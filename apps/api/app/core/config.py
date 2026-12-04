from __future__ import annotations

import os
from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_database_url() -> str:
    if os.getenv("VERCEL"):
        return "sqlite:////tmp/cosmivo_dev.db"
    return "sqlite:///./.data/cosmivo_dev.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    cosmivo_env: Literal["development", "test", "staging", "production"] = "development"
    cosmivo_log_level: str = "INFO"
    cosmivo_cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    cosmivo_base_url: str = "http://127.0.0.1:8000"

    cosmivo_database_url: str = Field(default_factory=_default_database_url)

    cosmivo_auth_mode: Literal["supabase", "dev_stub"] = "supabase"
    cosmivo_jwt_secret: str = "cosmivo-dev-only-jwt-secret-change-in-production-32chars"
    cosmivo_access_token_ttl_minutes: int = 60
    cosmivo_media_token_ttl_seconds: int = 300
    cosmivo_platform_admin_emails: str = "admin@cosmivo.local"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""

    cosmivo_storage_mode: Literal["supabase", "local"] = "local"

    cosmivo_stt_provider: Literal["mock", "sarvam", "deepgram"] = "mock"
    cosmivo_llm_provider: Literal["mock", "gemini", "openai"] = "mock"
    cosmivo_tts_provider: Literal["mock", "sarvam"] = "mock"
    sarvam_api_key: str = ""
    deepgram_api_key: str = ""
    gemini_api_key: str = ""
    openai_api_key: str = ""

    cosmivo_telephony_provider: Literal["disabled", "sandbox", "exotel"] = "sandbox"
    cosmivo_allow_live_pstn: bool = False
    exotel_account_sid: str = ""
    exotel_api_key: str = ""
    exotel_api_token: str = ""
    exotel_subdomain: str = ""
    exotel_webhook_secret: str = ""
    exotel_caller_id: str = ""

    cosmivo_default_calling_window_start: str = "09:00"
    cosmivo_default_calling_window_end: str = "21:00"
    cosmivo_default_timezone: str = "Asia/Kolkata"
    cosmivo_default_rate_paise_per_min: int = Field(default=500, ge=100)
    cosmivo_recording_enabled_default: bool = False

    razorpay_webhook_secret: str = ""
    sentry_dsn: str = ""

    @model_validator(mode="after")
    def validate_production_secrets(self) -> Settings:
        if self.cosmivo_env in {"staging", "production"}:
            if self.cosmivo_auth_mode != "supabase":
                raise ValueError("COSMIVO_AUTH_MODE must be 'supabase' in staging/production")
            if not self.supabase_url or not self.supabase_anon_key:
                raise ValueError("SUPABASE_URL and SUPABASE_ANON_KEY must be set in staging/production")
            if (
                not self.cosmivo_jwt_secret
                or "CHANGE_ME" in self.cosmivo_jwt_secret
                or "dev-only" in self.cosmivo_jwt_secret
                or len(self.cosmivo_jwt_secret) < 32
            ):
                raise ValueError(
                    "COSMIVO_JWT_SECRET must be set to a >=32 character random secret in staging/production"
                )
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cosmivo_cors_origins.split(",") if origin.strip()]

    @property
    def platform_admin_email_set(self) -> set[str]:
        return {
            email.strip().lower()
            for email in self.cosmivo_platform_admin_emails.split(",")
            if email.strip()
        }

    @property
    def effective_storage_mode(self) -> Literal["supabase", "local"]:
        if self.cosmivo_storage_mode == "supabase" and self.supabase_url and self.supabase_service_role_key:
            return "supabase"
        return "local"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
