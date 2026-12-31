from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    hub_url: str = "http://localhost:8000"
    agent_api_key: str = ""
    server_id: str = ""
    display_name: str = ""
    interval_seconds: int = 15
    proc_root: str = "/proc"
    root_fs: str = "/"
    collect_docker: bool = True
    docker_sock: str = "/var/run/docker.sock"
    officelab_log_containers: str = ""
    officelab_restart_containers: str = ""
    sys_root: str = "/sys"


settings = Settings()
