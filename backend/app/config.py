from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://officelab:change_me_strong@localhost:5432/officelab"
    postgres_user: str = ""
    postgres_password: str = ""
    postgres_db: str = ""
    postgres_host: str = "db"
    postgres_port: int = 5432
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://localhost:3001"
    agent_api_key: str = "change_me_agent_key"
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
