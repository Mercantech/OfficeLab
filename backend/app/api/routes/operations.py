"""Short-lived, one-shot Docker operations on the single OfficeLab API worker."""
import logging
import re
import time
from dataclasses import dataclass, field
from threading import Event, Lock
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from app.api.deps import require_agent_api_key, require_owner
from app.config import settings
from app.db.session import get_db
from app.schemas.metrics import ServerSummary
from app.services import metrics

router = APIRouter()
audit = logging.getLogger("uvicorn.error")
CLAIM_SECONDS = 10
RESULT_SECONDS = 26
RESTART_COOLDOWN = 60


class Operation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    target: str = Field(pattern=r"^[a-f0-9]{12}$")
    name: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$")
    action: Literal["logs", "restart"]
    lines: Literal[50, 100, 200] = 100
    confirm: bool = False


class Poll(BaseModel):
    model_config = ConfigDict(extra="forbid")
    server_id: str = Field(min_length=1, max_length=128)


class Result(Poll):
    id: UUID
    ok: bool = Field(strict=True)
    output: str = Field(max_length=32768)
    error: Literal["denied", "unavailable", "failed", "timeout"] | None = None

    @model_validator(mode="after")
    def valid_result(self):
        if self.ok != (self.error is None) or (not self.ok and self.output):
            raise ValueError("Invalid operation result")
        if len(self.output.encode("utf-8")) > 32768:
            raise ValueError("Output too large")
        return self


@dataclass
class Pending:
    request: Operation
    id: UUID = field(default_factory=uuid4)
    created: float = field(default_factory=time.monotonic)
    done: Event = field(default_factory=Event)
    claimed: bool = False
    result: Result | None = None


# No durable queue: a hub restart discards pending work and all log content.
# Hold the lock only while changing state, never during database or network I/O.
_lock = Lock()
_last_poll: dict[str, float] = {}
_pending: dict[str, Pending] = {}
_last_restart: dict[str, float] = {}


def _available(server_id: str) -> bool:
    return server_id in _last_poll and time.monotonic() - _last_poll[server_id] < 15


def attach_access(server: ServerSummary, owner: UUID) -> None:
    target = settings.ssh_targets_json.get(server.id, "")
    if re.fullmatch(r"(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*", target):
        server.ssh_target = target
    with _lock:
        server.operations_online = server.online and owner in settings.operators and _available(server.id)


@router.post("/operations/poll")
def poll(body: Poll, server_id: str = Depends(require_agent_api_key)):
    if body.server_id != server_id:
        raise HTTPException(403, "Agent not authorized for server")
    with _lock:
        now = time.monotonic()
        _last_poll[server_id] = now
        job = _pending.get(server_id)
        if not job or job.claimed or now - job.created >= CLAIM_SECONDS:
            return {"job": None}
        job.claimed = True
        if job.request.action == "restart":
            _last_restart[server_id] = now
        return {"job": {
            **job.request.model_dump(exclude={"confirm"}),
            "id": str(job.id),
            "expires_at": time.time() + CLAIM_SECONDS - (now - job.created),
        }}


@router.post("/operations/result")
def result(body: Result, server_id: str = Depends(require_agent_api_key)):
    if body.server_id != server_id:
        raise HTTPException(403, "Agent not authorized for server")
    with _lock:
        job = _pending.get(server_id)
        if (not job or not job.claimed or job.id != body.id or job.done.is_set()
                or time.monotonic() - job.created >= RESULT_SECONDS):
            raise HTTPException(409, "Unknown or expired operation")
        if job.request.action != "logs" and body.output:
            raise HTTPException(422, "Unexpected output")
        job.result = body
        job.done.set()
    return {"ok": True}


@router.post("/servers/{server_id}/operations")
def run(server_id: str, body: Operation, owner: UUID = Depends(require_owner), db: Session = Depends(get_db)):
    if owner not in settings.operators:
        raise HTTPException(403, "Din konto har kun læseadgang til overvågningen.")
    if server_id not in settings.agent_keys_json:
        raise HTTPException(404, "Ukendt maskine.")
    if body.action == "restart" and not body.confirm:
        raise HTTPException(409, "Bekræft genstarten.")
    server = metrics.get_server(db, server_id)
    db.close()  # Release the connection before waiting for a poll.
    if not server or not server.online:
        raise HTTPException(409, "Maskinen er offline.")
    item = next((c for c in server.containers if c.id == body.target and c.name == body.name), None)
    if not item:
        raise HTTPException(409, "Containeren er ændret. Opdatér listen.")
    if not item.can_logs or (body.action == "restart" and (not item.can_restart or item.state != "running")):
        raise HTTPException(403, "Handlingen er ikke tilladt på denne tjeneste.")

    with _lock:
        if server_id in _pending:
            raise HTTPException(409, "Der kører allerede en handling på maskinen.")
        if not _available(server_id):
            raise HTTPException(409, "Ingen forbindelse til styring på maskinen.")
        if (body.action == "restart" and server_id in _last_restart
                and time.monotonic() - _last_restart[server_id] < RESTART_COOLDOWN):
            raise HTTPException(429, "Vent et minut mellem genstarter på samme maskine.")
        job = _pending[server_id] = Pending(body)

    audit.info("operation id=%s owner=%s server=%s action=%s target=%s name=%s",
               job.id, owner, server_id, body.action, body.target, body.name)
    try:
        job.done.wait(CLAIM_SECONDS)
        if job.claimed and not job.done.is_set():
            job.done.wait(max(0, RESULT_SECONDS - (time.monotonic() - job.created)))
    finally:
        with _lock:
            _pending.pop(server_id)
    response = job.result
    outcome = ("ok" if response.ok else response.error) if response else "no-result"
    audit.info("operation id=%s claimed=%s outcome=%s", job.id, job.claimed, outcome)
    if not response and not job.claimed:
        raise HTTPException(504, "Agenten hentede ikke handlingen i tide. Den er annulleret.")
    if not response or response.error == "timeout":
        raise HTTPException(504, "Intet svar i tide. Kontrollér status, før du prøver igen.")
    if response.error == "denied":
        raise HTTPException(403, "Agenten afviste handlingen. Opdatér listen.")
    if not response.ok:
        raise HTTPException(502, "Agenten kunne ikke gennemføre handlingen. Kontrollér tjenestens status.")
    return {"output": response.output}
