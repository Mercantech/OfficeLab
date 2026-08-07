from __future__ import annotations

import logging
import time

import httpx

from agent.collector import collect_metrics
from agent.config import settings

logger = logging.getLogger(__name__)


def push_once(client: httpx.Client) -> None:
    payload = collect_metrics()
    url = settings.hub_url.rstrip("/") + "/api/ingest"
    response = client.post(
        url,
        json=payload,
        headers={"X-API-Key": settings.agent_api_key},
        timeout=15.0,
    )
    response.raise_for_status()
    logger.info(
        "Pushed metrics for %s (cpu=%.1f%%)",
        payload["server_id"],
        payload["cpu_percent"],
    )


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logger.info(
        "OfficeLab agent starting server_id=%s hub=%s interval=%ss",
        settings.server_id,
        settings.hub_url,
        settings.interval_seconds,
    )
    with httpx.Client() as client:
        while True:
            try:
                push_once(client)
            except Exception:
                logger.exception("Failed to push metrics")
            time.sleep(max(5, settings.interval_seconds))


if __name__ == "__main__":
    main()
