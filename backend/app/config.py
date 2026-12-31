from urllib.parse import quote_plus
from uuid import UUID

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    database_url: str = "postgresql+psycopg://officelab:change_me_strong@localhost:5432/officelab"
    postgres_user: str = ""
    postgres_password: str = ""
    postgres_db: str = ""
    postgres_host: str = "db"
    postgres_port: int = 5432
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://localhost:3001"
    auth_issuer: str = "https://auth.mercantec.tech"
    auth_audience: str = "mercantec-apps"
    jwks_uri: str = "https://auth.mercantec.tech/.well-known/jwks.json"
    auth_allowed_subs: str = ""
    operations_allowed_subs: str = ""
    ssh_targets_json: dict[str, str] = {}
    agent_keys_json: dict[str, SecretStr] = {}
    offline_timeout_seconds: int = 45
    metric_retention_days: int = 30
    alert_cpu_percent: float = 90.0
    alert_ram_percent: float = 90.0
    alert_disk_percent: float = 90.0
    alert_cooldown_seconds: int = 300
    service_checks: str = ""
    discord_enabled: bool = False
    discord_bot_token: str = ""
    discord_guild_id: str = ""
    discord_alert_channel_id: str = ""
    discord_owner_user_id: str = ""

    @field_validator("agent_keys_json")
    @classmethod
    def validate_agent_keys(cls, keys: dict[str, SecretStr]) -> dict[str, SecretStr]:
        seen = set()
        for server_id, secret in keys.items():
            key = secret.get_secret_value()
            if not server_id.strip() or len(key) < 32 or not key.isascii() or not key.isprintable() or key in seen:
                raise ValueError("Each server needs a unique agent key of at least 32 ASCII characters")
            seen.add(key)
        return keys

    @property
    def allowed_subjects(self) -> set[UUID]:
        return {UUID(value.strip()) for value in self.auth_allowed_subs.split(",") if value.strip()}

    @property
    def operators(self) -> set[UUID]:
        configured = {UUID(s.strip()) for s in self.operations_allowed_subs.split(",") if s.strip()}
        return configured & self.allowed_subjects

    @property
    def resolved_database_url(self) -> str:
        if self.postgres_user and self.postgres_password and self.postgres_db:
            user = quote_plus(self.postgres_user)
            password = quote_plus(self.postgres_password)
            return (
                f"postgresql+psycopg://{user}:{password}"
                f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
            )
        return self.database_url

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
