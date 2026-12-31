"""Host-approved Docker actions. The hub cannot supply commands, paths or Docker options."""
from __future__ import annotations

import logging
import re
import time
from collections import deque
from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field

from agent.config import settings

logger = logging.getLogger(__name__)
_NAME = r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$"
_PRIVATE = re.compile(
    r"(?:^|[_.-])(?:auth\w*|oauth\w*|keycloak|vault\w*|security|twingate|tunnel|cloudflared|"
    r"wireguard|tailscale|ssh\w*|officelab|agent|watchtower|dokploy|login|sso|oidc)(?:[_.-]|$)", re.I,
)
_INFRA = re.compile(
    r"(?:^|[_.-])(?:db|database|postgres\w*|pg\w*|mongo\w*|mssql\w*|mysql\w*|mariadb\w*|redis|"
    r"valkey|cache|minio|memcached|elasticsearch|rabbitmq|broker|mqtt|kafka|mosquitto|traefik|"
    r"proxy|caddy|loki|grafana|prometheus|infra|gateway|backup|uptime|uptimedaddy|monitoring)(?:[_.-]|$)", re.I,
)


class Job(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    id: str = Field(pattern=r"^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$")
    target: str = Field(pattern=r"^[a-f0-9]{12}$")
    name: str = Field(pattern=_NAME)
    action: Literal["logs", "restart"]
    lines: Literal[50, 100, 200]
    expires_at: float


@lru_cache(maxsize=2)
def _names(value: str) -> frozenset[str]:
    return frozenset(name.strip() for name in value.split(",") if re.fullmatch(_NAME, name.strip()))


def enabled() -> bool:
    if not settings.collect_docker or not settings.officelab_log_containers:
        return False
    try:
        url = urlsplit(settings.hub_url)
    except ValueError:
        return False
    return bool(url.scheme == "https" and url.hostname and url.username is None
                and not url.query and not url.fragment and _names(settings.officelab_log_containers))


def capabilities(name: str, image: str, labels: dict | None, state: str) -> dict[str, bool]:
    denied = {"can_logs": False, "can_restart": False}
    if not enabled() or name not in _names(settings.officelab_log_containers):
        return denied
    service = (labels or {}).get("com.docker.compose.service") or ""
    image = image.rsplit("/", 1)[-1].split("@")[0].split(":")[0]
    if any(_PRIVATE.search(s) for s in (name, image, service)):
        return denied
    restart = state == "running" and name in _names(settings.officelab_restart_containers)
    # A Compose project such as postgres-lab can also have a web application.
    project = (labels or {}).get("com.docker.compose.project")
    if project and service in {"web", "portal", "api", "frontend"}:
        name = name.removeprefix(project + "-")
        image = image.removeprefix(project + "-")
    protected = any(_INFRA.search(s) for s in (name, image, service))
    return {"can_logs": True, "can_restart": restart and not protected}


def _redact(data: bytes) -> str:
    text = data.decode("utf-8", errors="replace")
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x1f\x7f]", "", text)
    if settings.agent_api_key:
        text = text.replace(settings.agent_api_key, "[redacted]")
    text = re.sub(r"(?i)([a-z][a-z0-9+.-]{0,24}://)[^/\s@]+@", r"\1[redacted]@", text)
    text = re.sub(r"(?i)\b(?:bearer|basic)\s+\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+", "[redacted]", text)
    text = re.sub(
        r"(?i)((?:password|passwd|pwd|secret|token|(?:api|private|access)[_-]?key|authorization|"
        r"""cookie|session|signature|[?&](?:code|key|sig|auth))["']?[ \t]*[:=][ \t]*).*""",
        r"\1[redacted]", text,
    )
    if "PRIVATE KEY-----" in text:
        return "[redacted]"
    return text.encode("utf-8")[-32768:].decode("utf-8", errors="ignore")


def _logs(docker: httpx.Client, cid: str, lines: int, tty: bool) -> str:
    params = {"stdout": 1, "stderr": 1, "tail": lines, "timestamps": 1, "follow": 0}
    data = bytearray()
    deadline = time.monotonic() + 8
    with docker.stream("GET", f"/containers/{cid}/logs", params=params) as response:
        response.raise_for_status()
        for chunk in response.iter_bytes():
            if time.monotonic() > deadline:
                raise TimeoutError
            if len(data) + len(chunk) > 1024 * 1024:
                raise ValueError("Log response too large")
            data.extend(chunk)
    if tty:
        return _redact(data)
    # Non-TTY streams use 8-byte stdout/stderr headers, independent of HTTP chunks.
    plain = bytearray()
    pos = 0
    while pos < len(data):
        header = data[pos:pos + 8]
        if len(header) != 8 or header[0] not in (1, 2) or any(header[1:4]):
            raise ValueError("Invalid Docker log frame")
        pos += 8
        end = pos + int.from_bytes(header[4:], "big")
        if end > len(data):
            raise ValueError("Incomplete Docker log frame")
        plain.extend(data[pos:end])
        pos = end
    return _redact(plain)


def _execute(docker: httpx.Client, job: Job) -> str:
    if not 0 < job.expires_at - time.time() <= 60:
        raise TimeoutError
    if not capabilities(job.name, "", None, "running")["can_logs"] or (
        job.action == "restart" and job.name not in _names(settings.officelab_restart_containers)
    ):
        raise PermissionError
    response = docker.get(f"/containers/{job.target}/json")
    response.raise_for_status()
    info = response.json()
    cid = info["Id"]
    if (not re.fullmatch("[0-9a-f]{64}", cid) or not cid.startswith(job.target)
            or info["Name"] != "/" + job.name):
        raise PermissionError
    config = info["Config"]
    allowed = capabilities(job.name, config["Image"], config.get("Labels"), info["State"]["Status"])
    if not allowed["can_" + job.action]:
        raise PermissionError
    if time.time() >= job.expires_at:
        raise TimeoutError
    if job.action == "logs":
        return _logs(docker, cid, job.lines, config["Tty"])
    # Never restart via a mutable name or a short ID.
    response = docker.post(f"/containers/{cid}/restart", params={"t": 10}, timeout=13)
    response.raise_for_status()
    if response.status_code != 204:
        raise ValueError("Unexpected Docker response")
    current = docker.get(f"/containers/{cid}/json")
    current.raise_for_status()
    if current.json()["State"]["Status"] != "running":
        raise ValueError("Container did not stay running")
    return ""


def poll(hub: httpx.Client, docker: httpx.Client, seen: deque[str]) -> None:
    identity = {"server_id": settings.server_id}
    response = hub.post("poll", json=identity)
    response.raise_for_status()
    raw = response.json()["job"]
    if raw is None:
        return
    job = Job.model_validate(raw)
    if job.id in seen:
        return
    seen.append(job.id)  # A lost result must never cause a second restart.
    output = ""
    error = None
    try:
        output = _execute(docker, job)
    except PermissionError:
        error = "denied"
    except (TimeoutError, httpx.TimeoutException):
        error = "timeout"
    except httpx.RequestError:
        error = "unavailable"
    except Exception:
        error = "failed"
    result = {**identity, "id": job.id, "ok": error is None, "output": output, "error": error}
    hub.post("result", json=result).raise_for_status()


def run() -> None:
    if not enabled():
        return
    url = settings.hub_url.rstrip("/") + "/api/operations/"
    seen: deque[str] = deque(maxlen=256)
    headers = {"X-API-Key": settings.agent_api_key}
    transport = httpx.HTTPTransport(uds=settings.docker_sock)
    with (httpx.Client(base_url=url, headers=headers, timeout=5, trust_env=False) as hub,
          httpx.Client(base_url="http://docker", transport=transport, timeout=3) as docker):
        failures = 0
        while True:
            try:
                poll(hub, docker, seen)
                failures = 0
            except Exception:
                failures += 1
                if failures == 1:
                    logger.warning("Agent operations unavailable")
            time.sleep(min(30, 4 * max(1, failures)))
