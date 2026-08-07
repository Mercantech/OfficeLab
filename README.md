# OfficeLab

Monitoring hub til Office Cluster-labbet: agents på hver Ubuntu-host pusher metrics til en central hub (Postgres + API + dashboard + Discord).

## Stack

| Service | Rolle |
|---------|--------|
| `db` | Postgres 16 |
| `api` | FastAPI ingest + server/history endpoints |
| `discord-bot` | `/status`, `/server` + offline/threshold alerts |
| `frontend` | Vite/React dashboard (nginx) |
| `agent/` | Metrics agent (deployes pr. host) |

## Hurtig start (hub)

```bash
cp .env.example .env
# ret AGENT_API_KEY, POSTGRES_PASSWORD, evt. Discord

docker compose up -d --build
```

- Dashboard: http://localhost:3001  
- API health: http://localhost:8000/health  
- Ingest: `POST /api/ingest` med header `X-API-Key`

## Agent på hver server

### Docker (anbefalet)

```bash
cd agent
cp .env.example .env
# HUB_URL=https://office.mercantec.tech
# AGENT_API_KEY=<samme som hub>
# SERVER_ID=server-1   # unik pr. host
# DISPLAY_NAME=Office 1

docker compose up -d --build
```

Agenten kører med `pid: host` og monterer `/proc` + `/` read-only for host-metrics.

### systemd (valgfri)

```bash
cd agent
sudo ./install-systemd.sh
sudo nano /opt/officelab-agent/.env
sudo systemctl start officelab-agent
```

## Discord

Sæt i `.env`:

```env
DISCORD_ENABLED=true
DISCORD_BOT_TOKEN=...
DISCORD_GUILD_ID=...
DISCORD_ALERT_CHANNEL_ID=...
```

Commands: `/status`, `/server <navn>`  
Alerts ved offline og CPU/RAM/disk over threshold (default 90%, cooldown 300s).

## Dokploy + Traefik

Brug **`docker-compose.dokploy.yml`** (ikke den lokale `docker-compose.yml`).

Routing til `https://office.mercantec.tech`:

1. Cloudflare: `*.mercantec.tech` wildcard CNAME → tunnel  
2. Tunnel ingress: `*.mercantec.tech` → `http://localhost:80`  
3. Traefik labels: `Host(\`office.mercantec.tech\`)` → `frontend:80`

I Dokploy Environment:

```env
APP_DOMAIN=office.mercantec.tech
CORS_ORIGINS=https://office.mercantec.tech
AGENT_API_KEY=...
POSTGRES_PASSWORD=...
```

Agents sætter `HUB_URL=https://office.mercantec.tech` (ingest går via nginx `/api/` proxy).

Deploy `agent/docker-compose.yml` som separat app pr. host (eller manuelt på hver Ubuntu-boks).

Lokal udvikling: `docker compose up -d --build` (root `docker-compose.yml`).

## API

- `POST /api/ingest` — agent push (`X-API-Key`)
- `GET /api/servers`
- `GET /api/servers/:id`
- `GET /api/servers/:id/history?range=1h|6h|24h|7d`
- `GET /api/health`

Metric-retention: 7 dage (konfigurerbart via `METRIC_RETENTION_DAYS`).

## Tilføj ny server

1. Deploy agent med unik `SERVER_ID`
2. Samme `AGENT_API_KEY` og `HUB_URL`
3. Serveren dukker automatisk op i dashboard og Discord
