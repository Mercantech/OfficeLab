# OfficeLab

Monitoring hub til Office Cluster-labbet: agents på hver Ubuntu-host pusher metrics til en central hub (Postgres + API + dashboard + Discord).

## Stack

| Service | Rolle |
|---------|--------|
| `db` | Postgres 16 |
| `api` | FastAPI ingest, history, checks, alerts |
| `discord-bot` | `/status`, `/server` + alert fan-out |
| `frontend` | Vite/React dashboard (nginx) |
| `agent/` | Metrics + Docker/temp/GPU agent (pr. host) |

## Hurtig start (hub)

```bash
cp .env.example .env
# ret AGENT_API_KEY, POSTGRES_PASSWORD, evt. Discord + SERVICE_CHECKS

docker compose up -d --build
```

- Dashboard: http://localhost:3001  
- API health: http://localhost:8000/health  

## Agent på hver server

```bash
cd agent
cp .env.example .env
# HUB_URL=https://office.mercantec.tech
# AGENT_API_KEY=<samme som hub>
# SERVER_ID=server-1
# DISPLAY_NAME=Office 1

docker compose up -d --build
```

Agenten monterer `/proc`, `/sys`, `/` (ro) og `/var/run/docker.sock` for host-metrics + containere.  
GPU (NVIDIA) kræver `nvidia-smi` på hosten.

Valgfri systemd: `sudo ./install-systemd.sh`

## Features

- CPU/RAM/disk, hardware-model, uptime
- Docker-containere, temperaturer, GPU, net pr. interface
- Service checks via `SERVICE_CHECKS` env (read-only på sitet)
- Alert-historik (offline/threshold) + Discord fan-out
- Historik op til 30 dage + downtime + sammenlign-side

```env
SERVICE_CHECKS=office|https://office.mercantec.tech/health|60,econ|https://econ.mercantec.tech/health|60
METRIC_RETENTION_DAYS=30
```

## Discord

```env
DISCORD_ENABLED=true
DISCORD_BOT_TOKEN=...
DISCORD_GUILD_ID=...
DISCORD_ALERT_CHANNEL_ID=...
```

## Dokploy + Traefik

Brug **`docker-compose.dokploy.yml`**.

```env
APP_DOMAIN=office.mercantec.tech
CORS_ORIGINS=https://office.mercantec.tech
AGENT_API_KEY=...
POSTGRES_PASSWORD=...
SERVICE_CHECKS=office|https://office.mercantec.tech/health|60
```

## API

- `POST /api/ingest`
- `GET /api/servers` · `/api/servers/:id` · `/api/servers/:id/history?range=1h|6h|24h|7d|30d`
- `GET /api/compare?ids=a,b&range=24h`
- `GET /api/alerts` · `GET /api/checks` · `GET /api/health`
