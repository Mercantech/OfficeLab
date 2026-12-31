"""OfficeLab access checks for network history and explicit router actions."""
import json
import socket
import time
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from app.api.deps import require_owner
from app.config import settings

router = APIRouter(prefix="/network")
Mac = Annotated[str, Field(pattern=r"^([0-9A-F]{2}:){5}[0-9A-F]{2}$")]


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class History(Command):
    mac: Mac
    period: Literal["1h", "24h", "7d"]


class Edit(Command):
    action: Literal["preview"]
    mac: Mac
    ip: str = Field(max_length=15)
    description: str = Field(min_length=1, max_length=63)


class Select(Command):
    action: Literal["ping", "release"]
    mac: Mac


class Apply(Command):
    action: Literal["apply", "policy_apply"]
    token: str = Field(pattern=r"^[a-zA-Z0-9_-]{43}$")
    confirm: bool


class PreviewPolicy(Command):
    action: Literal["policy_preview"]
    mac: Mac
    kind: Literal["priority", "pause"]
    enable: bool


class SimpleAction(Command):
    action: Literal["test", "auto_on", "auto_off", "discord_off"]


class Discord(Command):
    action: Literal["discord_on"]
    url: SecretStr


class Label(Command):
    action: Literal["label"]
    mac: Mac
    alias: str = Field(max_length=48)
    trusted: bool
    watch: bool


def call(owner: UUID, payload: dict):
    try:
        msg = dict(**payload, owner=str(owner), operator=owner in settings.operators, issued=time.time())
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(28)
            sock.connect("/run/office-network/office.sock")
            sock.sendall(json.dumps(msg).encode() + b"\n")
            with sock.makefile("rb") as stream:
                result = json.loads(stream.readline(2_000_000))
        if "error" in result:
            raise HTTPException(result["status"], result["error"])
        return result["data"]
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "Måleren svarede ikke. Kontrollér status, før du prøver igen.") from exc


@router.get("/manage")
def overview(owner: UUID = Depends(require_owner)):
    return call(owner, {"action":"overview"})


# Keep device identifiers out of URLs and access logs.
@router.post("/history")
def history(body: History, owner: UUID = Depends(require_owner)):
    return call(owner, {"action": "history", **body.model_dump()})


@router.get("/health")
def health(owner: UUID = Depends(require_owner)):
    return call(owner, {"action": "health"})


@router.post("/manage")
def manage(
    request: Request,
    body: Annotated[
        Edit | Select | Apply | Label | PreviewPolicy | SimpleAction | Discord,
        Body(discriminator="action"),
    ],
    owner: UUID = Depends(require_owner),
):
    if owner not in settings.operators:
        raise HTTPException(403, "Kun OfficeLab-operatører har adgang til handlinger.")
    if request.headers.get("origin") != "https://office.mercantec.tech":
        raise HTTPException(403, "Brug OfficeLabs egen side.")
    if isinstance(body, Apply) and not body.confirm:
        raise HTTPException(409, "Bekræft ændringen.")
    if isinstance(body, Discord):
        url = body.url.get_secret_value().strip()
        if not url.isascii() or not 1 <= len(url) <= 300:
            raise HTTPException(422, "Ugyldig webhook.")
        return call(owner, {"action": body.action, "url": url})
    return call(owner, body.model_dump())
