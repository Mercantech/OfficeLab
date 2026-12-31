import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Boxes,
  ChevronDown,
  Clock3,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  RadioTower,
  RefreshCw,
  Thermometer,
  type LucideIcon,
} from "lucide-react";
import { fetchHistory, fetchServer, type ServerSummary } from "../api/client";
import ContainerTable, { isContainerIssue, servicesPath } from "../components/ContainerTable";
import { RangeSelect } from "../components/Controls";
import MetricsChart from "../components/MetricsChart";
import { usePolling } from "../usePolling";
import type { ChartRange } from "../utils/charts";
import { formatBytes, formatCpuPower, formatUptime, hasDockerMetrics, isWindows, serverLabel, awaitingData } from "../utils/format";
import "../server.css";

const decimal = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 1 });
const load = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Usage({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value?: number;
  detail: string;
}) {
  const high = value != null && value >= 90;
  return (
    <div className="sd-stat" data-high={high}>
      <span>
        <Icon size={16} aria-hidden />
        {label}
      </span>
      <strong>{value == null ? "—" : decimal.format(value) + " %"}</strong>
      <small>{detail}</small>
      {value != null && (
        <div className="sd-track" aria-hidden>
          <div style={{ width: Math.min(Math.max(value, 0), 100) + "%" }} />
        </div>
      )}
    </div>
  );
}

function ServerStats({ server }: { server: ServerSummary }) {
  const { latest: m, hardware, container_running: running, container_count: total } = server;
  const issues = server.containers.filter(isContainerIssue).length;
  const root = m?.disks.find((d) => d.mount === "/");
  const available = root?.available_bytes;
  const disk =
    available != null
      ? formatBytes(available) + " ledig"
      : m?.disk_total_bytes
        ? formatBytes(m.disk_used_bytes) + " af " + formatBytes(m.disk_total_bytes)
        : "—";

  return (
    <section className="panel sd-stats" aria-label="Seneste måling">
      <Usage
        label="CPU"
        icon={Cpu}
        value={m?.cpu_percent}
        detail={hardware?.cpu_cores_logical ? hardware.cpu_cores_logical + " logiske kerner" : "—"}
      />
      <Usage
        label="RAM"
        icon={MemoryStick}
        value={m?.ram_total_bytes ? m.ram_percent : undefined}
        detail={
          m?.ram_total_bytes ? formatBytes(m.ram_used_bytes) + " af " + formatBytes(m.ram_total_bytes) : "—"
        }
      />
      <Usage
        label={root?.label ? "Systemdisk " + root.label : "Disk"}
        icon={HardDrive}
        value={m?.disk_total_bytes ? m.disk_percent : undefined}
        detail={disk}
      />
      {!hasDockerMetrics(server) ? (
        <div className="sd-stat">
          <span><Boxes size={16} aria-hidden /> Docker</span>
          <strong>—</strong>
          <small>{m ? "Ikke tilgængelig" : "Afventer måling"}</small>
        </div>
      ) : <Link to={issues ? "?filter=issues#containers" : "#containers"} className="sd-stat sd-docker">
        <span>
          <Boxes size={16} aria-hidden />
          Docker
          <ArrowDownLeft size={15} aria-hidden />
        </span>
        <strong>
          {running}
          <span> / {total}</span>
        </strong>
        <small className={issues ? "sd-danger" : ""}>
          {issues ? issues + " med fejl" : total ? "Kørende containere" : "Ingen registreret"}
        </small>
      </Link>}
    </section>
  );
}

function SystemInfo({ server }: { server: ServerSummary }) {
  const { hardware, latest: m } = server;
  const facts = [
    ["Værtsnavn", server.hostname],
    ["Server-ID", server.id],
    ["OS", hardware?.os_name],
    ["CPU", hardware?.cpu_model],
    ["Kapacitet", formatCpuPower(hardware)],
    ...(isWindows(server) ? [] : [["Belastning 1 / 5 / 15 min.", m && [m.load_1, m.load_5, m.load_15].map(load.format).join(" · ")]]),
    [
      isWindows(server) ? "Systemdisk i brug" : "Disk i brug",
      m?.disk_total_bytes ? formatBytes(m.disk_used_bytes) + " af " + formatBytes(m.disk_total_bytes) : null,
    ],
    ["Netværk ind / ud", m && formatBytes(m.net_rx_bytes) + " / " + formatBytes(m.net_tx_bytes)],
  ];
  return (
    <section className="panel sd-info">
      <h2>System</h2>
      <dl>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function HostDetails({ server }: { server: ServerSummary }) {
  const { net_interfaces: nics = [], temperatures = [], gpus = [] } = server.host_extras ?? {};
  const drives = server.latest?.disks ?? [];
  const showDisks = drives.length > 1 || (drives.length > 0 && isWindows(server));
  if (!showDisks && !nics.length && !temperatures.length && !gpus.length) return null;
  return (
    <div className="sd-more">
      {showDisks && (
        <details className="panel" open>
          <summary>
            <HardDrive size={16} />
            Lokale drev <span>{drives.length}</span>
            <ChevronDown size={16} />
          </summary>
          <table>
            <thead>
              <tr><th>Drev</th><th>I brug</th><th>Ledig</th><th>I alt</th></tr>
            </thead>
            <tbody>
              {drives.map((d) => (
                <tr key={d.mount}>
                  <th scope="row">{d.label || d.mount}</th>
                  <td>{formatBytes(d.used_bytes)}</td>
                  <td>{d.available_bytes != null ? formatBytes(d.available_bytes) : "—"}</td>
                  <td>{formatBytes(d.total_bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {!!nics.length && (
        <details className="panel">
          <summary>
            <Network size={16} />
            Netværkskort <span>{nics.length}</span>
            <ChevronDown size={16} />
          </summary>
          <table>
            <thead>
              <tr>
                <th>Navn</th>
                <th>
                  <ArrowDownLeft size={13} /> Ind
                </th>
                <th>
                  <ArrowUpRight size={13} /> Ud
                </th>
              </tr>
            </thead>
            <tbody>
              {[...nics]
                .sort((a, b) => b.rx_bytes + b.tx_bytes - a.rx_bytes - a.tx_bytes)
                .map((n) => (
                  <tr key={n.name}>
                    <th scope="row">{n.name}</th>
                    <td>{formatBytes(n.rx_bytes)}</td>
                    <td>{formatBytes(n.tx_bytes)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </details>
      )}
      {(!!temperatures.length || !!gpus.length) && (
        <details className="panel" open={isWindows(server) && gpus.length > 0}>
          <summary>
            <Thermometer size={16} />
            Sensorer og GPU <span>{temperatures.length + gpus.length}</span>
            <ChevronDown size={16} />
          </summary>
          <dl>
            {gpus.map((gpu, index) => (
              <div key={index}>
                <dt>{gpu.name}</dt>
                <dd>
                  {[
                    gpu.util_percent != null && decimal.format(gpu.util_percent) + " %",
                    gpu.temp_c != null && decimal.format(gpu.temp_c) + " °C",
                    gpu.mem_used_mb != null &&
                      gpu.mem_total_mb != null &&
                      decimal.format(gpu.mem_used_mb) + " / " + decimal.format(gpu.mem_total_mb) + " MB",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </dd>
              </div>
            ))}
            {temperatures.map((t, i) => (
              <div key={t.label + i}>
                <dt>{t.label}</dt>
                <dd>{decimal.format(t.celsius)} °C</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

function ServerDetails({ id }: { id: string }) {
  const [range, setRange] = useState<ChartRange>("1h");
  const detail = usePolling(useCallback(() => fetchServer(id), [id]));
  const history = usePolling(
    useCallback(() => fetchHistory(id, range), [id, range]),
    30000,
  );
  const server = detail.data;
  const series = history.data?.range === range ? history.data : null;
  const waiting = detail.pending || history.pending;

  return (
    <div className="sd">
      <div className="sd-tools">
        <Link to="/" className="sd-back">
          <ArrowLeft size={16} /> Alle servere
        </Link>
        <div className="sd-refresh">
          {server?.last_seen_at && (
            <time dateTime={server.last_seen_at}>
              <span>Senest set </span>
              {new Date(server.last_seen_at).toLocaleString("da-DK")}
            </time>
          )}
          <button
            type="button"
            className="button"
            aria-label="Opdatér server og historik"
            title="Opdatér"
            onClick={() => {
              detail.refresh();
              history.refresh();
            }}
            disabled={waiting}
          >
            <RefreshCw size={15} aria-hidden />
          </button>
        </div>
      </div>
      {detail.error && (
        <p className="sd-error" role="alert">
          {server ? "Opdateringen mislykkedes. Seneste måling vises." : "Serveren kunne ikke hentes."}
        </p>
      )}
      {!server && !detail.error && (
        <p className="panel sd-loading" role="status">
          Henter server …
        </p>
      )}
      {server && awaitingData(server) ? (
        <>
          <h1 className="page-title">{serverLabel(server)}</h1>
          <div className="panel empty"><Clock3/>Afventer første måling</div>
        </>
      ) : server && (
        <>
          <div className="sd-title">
            <h1 className="page-title">{serverLabel(server)}</h1>
            <span className="sd-state" data-online={server.online && !detail.error}>
              {detail.error ? "Ukendt" : server.online ? "Online" : "Offline"}
            </span>
            {server.latest && (
              <span className="sd-uptime">
                <Clock3 size={15} />
                {server.online ? "Oppetid" : "Sidst målt oppetid"} {formatUptime(server.latest.uptime_seconds)}
              </span>
            )}
            <Link to={servicesPath(server.id)} className="button">
              <RadioTower /> Tjenester
            </Link>
          </div>
          <ServerStats server={server} />
          <div className="sd-graph-tools">
            <h2>Historik</h2>
            <RangeSelect value={range} onChange={setRange} />
          </div>
          {history.error && (
            <p className="sd-error" role="alert">
              {series
                ? "Historikken kunne ikke opdateres. Seneste målinger vises."
                : "Historikken kunne ikke hentes."}
            </p>
          )}
          <div className="sd-graph">
            <div className="sd-chart" aria-busy={history.pending}>
              {!series && !history.error ? (
                <p className="panel sd-loading" role="status">
                  Henter historik …
                </p>
              ) : (
                <MetricsChart
                  title="Ressourceforbrug"
                  showLoad={!isWindows(server)}
                  points={series?.points ?? []}
                  range={range}
                  downtime={series?.downtime ?? []}
                  height={200}
                />
              )}
            </div>
            <SystemInfo server={server} />
          </div>
          <HostDetails server={server} />
          {hasDockerMetrics(server) && <ContainerTable
            serverId={server.id}
            containers={server.containers}
            running={server.container_running}
            total={server.container_count}
          />}
        </>
      )}
    </div>
  );
}

export default function ServerPage() {
  const { id = "" } = useParams();
  return <ServerDetails key={id} id={id} />;
}
