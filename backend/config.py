"""Application configuration loaded from .env for MOiE Mentoring Platform."""

from functools import lru_cache
import os
from dotenv import load_dotenv
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(_ROOT_DIR, ".env"), override=False)


class Settings(BaseSettings):
    # Own PostgreSQL database (separate from COE Hub; override in .env)
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/moie_mentor"

    @field_validator("DATABASE_URL")
    @classmethod
    def _strip_database_url(cls, v: str) -> str:
        return v.strip()

    # COE Hub bridge connection
    COE_HUB_BASE_URL: str = "http://localhost:8000"
    COE_HUB_API_KEY: str = "qai_live_moie_dev_service_key_change_in_prod"
    # auto = try live COE Hub first, fall back cleanly to seeded mock mode when offline/404
    # live = require live COE Hub | mock = always use local mock/seed mode
    COE_HUB_MODE: str = "auto"
    # Optional dedicated COE Hub account used for background jobs (startup roster sync, scheduler).
    # Without it, background paths reuse the most recent logged-in user's Hub token.
    COE_HUB_SERVICE_EMAIL: str = ""
    COE_HUB_SERVICE_PASSWORD: str = ""
    MOIE_WEBHOOK_SECRET: str = "moie_dev_hmac_webhook_secret_change_in_prod"

    # Shared JWT Auth (must match COE Hub SECRET_KEY & ALGORITHM)
    SECRET_KEY: str = "qa-assistant-super-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 24

    # CORS
    CORS_ALLOW_ORIGINS: str = "http://localhost:5174,http://localhost:5173,http://localhost:3000"

    # Local LLM (Ollama)
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_CHAT_MODEL: str = "llama3.2:1b"
    OLLAMA_FAST_MODEL: str = "llama3.2:1b"
    OLLAMA_EMBED_MODEL: str = "nomic-embed-text:latest"

    # Timezone
    DEFAULT_TIMEZONE: str = "Asia/Kolkata"

    # iTransform Learning Platform
    ITRANSFORM_BASE_URL: str = "https://itransform.example.com"
    ITRANSFORM_API_KEY: str = ""
    ITRANSFORM_WEBHOOK_SECRET: str = "moie_itransform_webhook_secret_dev"
    ITRANSFORM_SYNC_MODE: str = "fallback"  # api | lti_xapi | fallback

    # Runtime toggles
    ENABLE_SCHEDULER: bool = True

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ALLOW_ORIGINS.split(",") if o.strip()]

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
