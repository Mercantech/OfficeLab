from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_agent_api_key, require_owner
from app.api.routes.operations import attach_access
from app.db.session import get_db
from app.schemas.metrics import (
    AlertEventOut,
    CompareResponse,
    HistoryResponse,
    IngestPayload,
    ServerDetail,
    ServerSummary,
    ServiceCheckLatest,
)
from app.services import alerts as alerts_service
from app.services import checks as checks_service
from app.services import metrics as metrics_service

router = APIRouter(dependencies=[Depends(require_owner)])
agent_router = APIRouter()


@agent_router.post("/ingest", status_code=status.HTTP_202_ACCEPTED)
def ingest(
    payload: IngestPayload,
    server_id: str = Depends(require_agent_api_key),
    db: Session = Depends(get_db),
):
    if server_id != payload.server_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Agent not authorized for server")
    server = metrics_service.ingest_metrics(db, payload)
    return {"ok": True, "server_id": server.id}


@router.get("/session")
def session():
    return {"authenticated": True}


@router.get("/servers", response_model=list[ServerSummary])
def servers(db: Session = Depends(get_db), owner: UUID = Depends(require_owner)):
    result = metrics_service.list_servers(db)
    for server in result:
        attach_access(server, owner)
    return result


@router.get("/servers/{server_id}", response_model=ServerDetail)
def server_detail(server_id: str, db: Session = Depends(get_db), owner: UUID = Depends(require_owner)):
    detail = metrics_service.get_server(db, server_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Server not found")
    attach_access(detail, owner)
    return detail


@router.get("/servers/{server_id}/history", response_model=HistoryResponse)
def server_history(
    server_id: str,
    range: str = Query(default="1h", pattern="^(1h|6h|24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    history = metrics_service.get_history(db, server_id, range)
    if history is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return history


@router.get("/compare", response_model=CompareResponse)
def compare(
    ids: str = Query(..., description="Comma-separated server ids"),
    range: str = Query(default="24h", pattern="^(1h|6h|24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    server_ids = [s.strip() for s in ids.split(",") if s.strip()]
    if not server_ids:
        raise HTTPException(status_code=400, detail="No server ids provided")
    return metrics_service.compare_servers(db, server_ids, range)


@router.get("/alerts", response_model=list[AlertEventOut])
def alerts(limit: int = Query(default=50, ge=1, le=500), db: Session = Depends(get_db)):
    return alerts_service.list_alerts(db, limit=limit)


@router.get("/checks", response_model=list[ServiceCheckLatest])
def checks(db: Session = Depends(get_db)):
    return checks_service.list_checks(db)
