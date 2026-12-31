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
# Udfyld AUTH_ALLOWED_SUBS, AGENT_KEYS_JSON og POSTGRES_PASSWORD i .env

docker compose up -d --build
```

- Dashboard: http://localhost:3001  
- API health: http://localhost:8000/health  

## Adgang

Mercantec Auth bruger en offentlig klient med Authorization Code og PKCE S256.
Registrér den eksakte callback `https://office.mercantec.tech/auth/callback` for `officelab`.
Lokal udvikling kræver tilsvarende godkendt origin og callback samt korrekt `VITE_AUTH_CLIENT_ID`.
`AUTH_ALLOWED_SUBS` indeholder en kommasepareret liste af godkendte bruger-GUID'er fra Auth.
Uden tilladelse returnerer API'et 403. Kun sundhedstjek er offentlige.

Hubben læser `AGENT_KEYS_JSON` som et JSON-objekt fra server-id til unik nøgle.
Brug enkeltanførselstegn om JSON i Compose-miljøet. Generér mindst 32 tilfældige bytes pr.
server, f.eks. med `openssl rand -hex 32`. Læg kun den pågældende nøgle i agentens
`AGENT_API_KEY` og brug det matchende `SERVER_ID`. Hubben viser de konfigurerede servere
og bevarer tidligere målinger efter de normale regler for historik.

## Agent på hver server

### Anbefalet: image + auto-update (ingen SSH ved opdateringer)

CI pusher `ghcr.io/mercantech/officelab-agent:latest` ved ændringer i `agent/` på `main`.

**Engang-setup pr. host:**

```bash
# 1) Log ind på GHCR (kun hvis pakken er privat)
echo YOUR_GHCR_TOKEN | docker login ghcr.io -u YOUR_GITHUB_USER --password-stdin

# 2) Hent compose (eller kopiér agent/-mappen én gang)
cd /opt/officelab-agent   # eller hvor compose ligger
cp .env.example .env
# ret HUB_URL, AGENT_API_KEY, SERVER_ID, DISPLAY_NAME
# ved privat pakke: GHCR_USER + GHCR_TOKEN i .env

# 3) Start agent + Watchtower
docker compose --profile autoupdate up -d
```

Herefter: merge til `main` → GitHub Actions bygger image → Watchtower opdaterer agenten automatisk (~5 min).

Gør pakken **public** under GitHub → Packages → `officelab-agent` (nemmest), eller brug `GHCR_USER`/`GHCR_TOKEN` med `read:packages`.

### Manuel / lokal build

```bash
cd agent
cp .env.example .env
docker compose up -d --build
```

Agenten monterer `/proc`, `/sys`, værtsnavn, OS-oplysninger og Docker-socket. Adgang til Docker-socket kræver en betroet agent. GPU-telemetri kræver at `nvidia-smi` er tilgængelig i agentmiljøet. Valgfri systemd: `sudo ./install-systemd.sh`.

## Tjenester og terminal

Under **Tjenester** kan ejeren søge i Docker på tværs af maskinerne. Styring er slået fra
som standard. Angiv operatørens Mercantec Auth-GUID i både `AUTH_ALLOWED_SUBS` og
`OPERATIONS_ALLOWED_SUBS` på hubben. Angiv de præcise containernavne lokalt på hver
Linux-agent og anvend HTTPS til hubben.

```env
OFFICELAB_LOG_CONTAINERS=demo-web-1,demo-api-1
OFFICELAB_RESTART_CONTAINERS=demo-web-1
```

Genstart kræver begge lister, en kørende container, matchende ID og navn samt bekræftelse
i brugerfladen. Agenten kontrollerer mål og rettigheder igen før handlingen. Der går mindst
ét minut mellem genstarter på samme vært. Fjern navnene fra agentens miljø og genskab
agentcontaineren for at lukke adgangen.

Hubben kører med én Uvicorn-proces. Ventende handlinger lever kun i hukommelsen og
udløber efter 10 sekunder uden afhentning. API-loggen indeholder handling, operatør,
mål og resultat. Logudsnit lagres ikke i databasen. Agenten maskerer kendte nøgleformater,
men applikationslogs kan stadig indeholde følsomme oplysninger.

Angiv SSH-mål i hubbens `SSH_TARGETS_JSON`, fx `'{"mainhost":"MainHost"}'`. Brug de lokale
SSH-aliaser `MainHost`, `OLC-Laptop` og `bigmachine` samt et Windows-mål på formen
`bruger@IPv4`. Installér den valgfrie Windows-hjælper i egen brugerprofil fra repo-roden
med `./tools/ssh-launcher/Install-OfficeSsh.ps1 -WindowsTarget bruger@192.0.2.1` med dit
eget mål. Brug `-Uninstall` for at fjerne registreringen. Hjælperen åbner kun de fire
faste værter efter lokal bekræftelse. SSH-login håndteres af Windows OpenSSH.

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
POSTGRES_PASSWORD=...
SERVICE_CHECKS=office|https://office.mercantec.tech/health|60
```

## API

- `POST /api/ingest` med `X-API-Key` for den konkrete server
- `GET /api/session` og alle driftsdata kræver Bearer-token fra Mercantec Auth
- `GET /api/servers` · `/api/servers/:id` · `/api/servers/:id/history?range=1h|6h|24h|7d|30d`
- `GET /api/compare?ids=a,b&range=24h`
- `GET /api/alerts` · `GET /api/checks` · `GET /api/health`

## Netværk

Åbn `/network` med en godkendt Mercantec-konto. Fanen **Trafik** viser tællere fra OfficeLab-agenter. Under **Enheder** kan du vælge en maskine, se lokal trafik og knytte den til en agent i din browser. Agenten måler maskinens samlede trafik. Lokale TCP-målinger viser kun observerede, længerevarende forbindelser til måle-pc’en.

Routerdata og handlinger kræver en separat måler på Docker-værten. Den installeres og vedligeholdes lokalt. Før en Dokploy-udrulning skal to eksterne Docker-volumener pege på målerens mapper.

- `officelab-network-snapshots` indeholder aggregerede JSON-filer for 5 min, 1 t, 24 t og 7 d. Nginx læser dem efter godkendelse via `/api/session`.
- `officelab-network-control` indeholder kun Unix-soklen `office.sock`. API'et kan sende validerede forespørgsler til den lokale proces. Montér aldrig målerens overordnede mappe med loginoplysninger og database.

Begge mapper monteres skrivebeskyttet. Ved bind-mounts kan volumenerne oprettes på værten med følgende kommandoer. Angiv først `NETWORK_STATE` som den absolutte sti til den eksisterende målers datamappe.

```bash
for dir in control snapshots; do
  test -d "${NETWORK_STATE:?}/$dir" || exit 1
  docker volume create --driver local --opt type=none --opt o=bind \
    --opt "device=$NETWORK_STATE/$dir" "officelab-network-$dir"
done
```

Kun brugere i både `AUTH_ALLOWED_SUBS` og `OPERATIONS_ALLOWED_SUBS` kan udføre handlinger fra den godkendte OfficeLab-origin. En DHCP-reservation kræver forhåndsvisning og en separat bekræftelse. Måleren kontrollerer aktuelt netværk, adressekonflikter og uændret konfiguration før skrivning. Undgå samtidig redigering via routerens administrationsside. Efter en IP-ændring skal klienten forny sit DHCP-lejemål.

### Kort, enhedsstyring og forbindelsesmålinger

- **Enheder** kan søges frem på navn, IP, MAC og producent. Producenten findes i måle-pc’ens lokale IEEE-register og gælder netkortet. Private MAC-adresser kan skjule producenten.
- **Kort** grupperer aktive klienter efter den forbindelse, routeren oplyser. Vælg en klient for at se detaljer.
- Under **Enheder → Styring** kan en operatør give høj prioritet eller sætte internetadgangen på pause. Begge kræver forhåndsvisning og bekræftelse inden 90 sekunder. En pause varer, indtil den fjernes. Brug filteret **Med styringsregler** for at finde klienten igen. Regler oprettet uden for OfficeLab administreres på routeren.
- Under **Hændelser → Forbind Discord** kan en operatør tilslutte en webhook til en privat tekstkanal. Måleren gemmer adressen krypteret og sender antallet af ukendte enheder og et link til siden. Markér kendte enheder under **Detaljer**.
- **Forbindelse** viser hastighedstest og daglig statistik over syv dage. Rapporterne kan hentes som CSV. Standardplanen er én test kl. 04 dansk tid. Testen bruger ca. 8 MB hos Cloudflare. Operatører kan slå planen fra og starte manuelle test med mindst ti minutters mellemrum.

Disse funktioner kræver en opdateret lokal måler med understøttelse af `health`, `policy_preview`, `policy_apply` og Discord. Hold webhook, routerkode og målerens database uden for repoet.
