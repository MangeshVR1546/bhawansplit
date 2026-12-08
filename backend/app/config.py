"""Runtime configuration loaded from environment variables or .env."""

from functools import lru_cache
from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DEV_SECRET = "local-dev-secret-change-before-deploy"


class Settings(BaseSettings):
    """Settings for local development and cloud deployment."""

    environment: Literal["development", "production"] = "development"
    database_url: str = "sqlite:///./bhawansplit.db"
    jwt_secret: str = DEFAULT_DEV_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_hours: int = 168
    enable_demo_mode: bool = True
    require_email_verification: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def normalized_database_url(self) -> str:
        """Normalize postgres:// or postgresql:// URLs to use psycopg v3 driver."""
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host.strip() and self.smtp_from.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
