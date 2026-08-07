from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_agent_api_key
from app.db.session import get_db
from app.schemas.metrics import HistoryResponse, IngestPayload, ServerDetail, ServerSummary
from app.services import metrics as metrics_service

router = APIRouter()


@router.post("/ingest", status_code=status.HTTP_202_ACCEPTED)
def ingest(
    payload: IngestPayload,
    db: Session = Depends(get_db),
    _: None = Depends(require_agent_api_key),
):
    server = metrics_service.ingest_metrics(db, payload)
    return {"ok": True, "server_id": server.id}


@router.get("/servers", response_model=list[ServerSummary])
def servers(db: Session = Depends(get_db)):
    return metrics_service.list_servers(db)


@router.get("/servers/{server_id}", response_model=ServerDetail)
def server_detail(server_id: str, db: Session = Depends(get_db)):
    detail = metrics_service.get_server(db, server_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return detail


@router.get("/servers/{server_id}/history", response_model=HistoryResponse)
def server_history(
    server_id: str,
    range: str = Query(default="1h", pattern="^(1h|6h|24h|7d)$"),
    db: Session = Depends(get_db),
):
    history = metrics_service.get_history(db, server_id, range)
    if history is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return history
