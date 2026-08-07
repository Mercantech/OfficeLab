from contextlib import asynccontextmanager
import logging

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import servers
from app.config import settings
from app.db.session import SessionLocal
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


@asynccontextmanager
async def lifespan(_app: FastAPI):
    scheduler.add_job(_run_retention, "interval", hours=6, id="metric_retention", replace_existing=True)
    scheduler.start()
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(title="OfficeLab Monitoring API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(servers.router, prefix="/api")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/health")
def api_health():
    return {"status": "ok"}
