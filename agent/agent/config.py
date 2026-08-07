from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    hub_url: str = "http://localhost:8000"
    agent_api_key: str = "change_me_agent_key"
    server_id: str = "server-1"
    display_name: str = ""
    interval_seconds: int = 15
    proc_root: str = "/proc"
    root_fs: str = "/"
    collect_docker: bool = True
    docker_sock: str = "/var/run/docker.sock"
    sys_root: str = "/sys"


settings = Settings()
