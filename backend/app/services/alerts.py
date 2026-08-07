from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import AlertEvent
from app.schemas.metrics import AlertEventOut


def record_alert(db: Session, *, server_id: str | None, kind: str, message: str) -> AlertEvent:
    event = AlertEvent(server_id=server_id, kind=kind, message=message)
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def list_alerts(db: Session, limit: int = 50) -> list[AlertEventOut]:
    rows = list(
        db.scalars(select(AlertEvent).order_by(desc(AlertEvent.created_at)).limit(max(1, min(limit, 500)))).all()
    )
    return [
        AlertEventOut(
            id=row.id,
            server_id=row.server_id,
            kind=row.kind,
            message=row.message,
            created_at=row.created_at,
        )
        for row in rows
    ]
