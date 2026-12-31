from contextlib import asynccontextmanager
import logging

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import network, operations, servers
from app.config import settings
from app.db.session import SessionLocal
from app.services import checks as checks_service
from app.services.alert_eval import evaluate_alerts
from app.services.metrics import purge_old_metrics

logger = logging.getLogger(__name__)
scheduler = BackgroundScheduler()


def _run_retention() -> None:
    db = SessionLocal()
    try:
        deleted = purge_old_metrics(db)
        if deleted:
            logger.info("Purged %s old metric samples", deleted)
    except Exception:
        logger.exception("Metric retention failed")
    finally:
        db.close()


def _run_service_checks() -> None:
    db = SessionLocal()
    try:
        ran = checks_service.run_due_checks(db)
        if ran:
            logger.info("Ran %s service checks", ran)
    except Exception:
        logger.exception("Service checks failed")
    finally:
        db.close()


def _run_alert_eval() -> None:
    try:
        msgs = evaluate_alerts()
        if msgs:
            logger.info("Recorded %s alerts", len(msgs))
    except Exception:
        logger.exception("Alert evaluation failed")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    scheduler.add_job(_run_retention, "interval", hours=6, id="metric_retention", replace_existing=True)
    scheduler.add_job(_run_service_checks, "interval", seconds=30, id="service_checks", replace_existing=True)
    scheduler.add_job(_run_alert_eval, "interval", seconds=30, id="alert_eval", replace_existing=True)
    scheduler.add_job(_run_service_checks, "date", id="initial_checks", replace_existing=True)
    scheduler.start()
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(title="OfficeLab Monitoring API", version="0.1.0", lifespan=lifespan, openapi_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def protect_responses(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    return response


app.include_router(servers.router, prefix="/api")
app.include_router(servers.agent_router, prefix="/api")
app.include_router(operations.router, prefix="/api")
app.include_router(network.router, prefix="/api")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/health")
def api_health():
    return {"status": "ok"}
