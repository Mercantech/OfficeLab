import { useCallback, useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, Link2, Unlink } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchHistory, fetchServers, type HistoryResponse, type ServerSummary } from "../api/client";
import { usePolling } from "../usePolling";
import { formatChartTick, type ChartRange } from "../utils/charts";
import { serverLabel } from "../utils/format";
import "./agentTraffic.css";

type Props = { mac?: string; name?: string };
type Point = { t: number; rx: number | null; tx: number | null; seconds: number };
const periods = { "1h": "1 t", "6h": "6 t", "24h": "24 t", "7d": "7 d", "30d": "30 d" };
// Maximum elapsed time between adjacent history buckets, with room for agent jitter.
const maxInterval = { "1h": 45, "6h": 75, "24h": 255, "7d": 1815, "30d": 7215 };
const decimal = (n: number, precision = 2) => n.toLocaleString("da-DK", { maximumFractionDigits: precision });
const rate = (n: number) => decimal(n, n > 1 ? 2 : 4) + " Mbit/s";
const volume = (bytes: number) => {
  const scale = Math.min(4, Math.floor(Math.log10(Math.max(1, bytes)) / 3));
  return decimal(bytes / 1000 ** scale) + " " + ["B", "kB", "MB", "GB", "TB"][scale];
};

function calculate(history: HistoryResponse, range: ChartRange) {
  const rows: Point[] = [];
  let rxBytes = 0,
    txBytes = 0,
    duration = 0,
    gaps = 0;
  const outages = history.downtime.map(({ start, end }) => [
    Date.parse(start),
    end ? Date.parse(end) : Infinity,
  ]);
  for (let i = 1; i < history.points.length; i++) {
    const a = history.points[i - 1],
      b = history.points[i];
    const t = Date.parse(b.collected_at),
      from = Date.parse(a.collected_at);
    const seconds = (t - from) / 1000;
    const rx = b.net_rx_bytes - a.net_rx_bytes,
      tx = b.net_tx_bytes - a.net_tx_bytes;
    const counters = [
      a.net_rx_bytes,
      a.net_tx_bytes,
      b.net_rx_bytes,
      b.net_tx_bytes,
      a.uptime_seconds,
      b.uptime_seconds,
    ];
    if (
      !counters.every((n) => Number.isFinite(n) && n >= 0) ||
      rx < 0 ||
      tx < 0 ||
      !(seconds > 0 && seconds <= maxInterval[range]) ||
      b.uptime_seconds < a.uptime_seconds ||
      outages.some(([start, end]) => from < end && t > start)
    ) {
      gaps++;
      if (Number.isFinite(t)) rows.push({ t, rx: null, tx: null, seconds: 0 });
      continue;
    }
    duration += seconds;
    rxBytes += rx;
    txBytes += tx;
    rows.push({ t, rx: (8 * rx) / seconds / 1e6, tx: (8 * tx) / seconds / 1e6, seconds });
  }
  return { rows, duration, gaps, rxBytes, txBytes };
}

function download(rows: Point[], period: ChartRange) {
  // Only timestamps and numeric observations. Nulls indicate incomplete intervals.
  const text = [
    "Tid (UTC);Sekunder;Modtaget (Mbit/s);Sendt (Mbit/s)",
    ...rows.map((row) =>
      [
        new Date(row.t).toISOString(),
        ...[row.seconds || null, row.rx, row.tx].map((n) =>
          n == null ? "" : n.toString().replace(".", ","),
        ),
      ].join(";"),
    ),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "officelab-trafik-" + period + "-" + new Date().toISOString().slice(0, 10) + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function History({ server }: { server: ServerSummary }) {
  const [period, choose] = useState<ChartRange>("1h");
  const id = useId().replace(/:/g, "");
  const { data, error, refresh } = usePolling(
    useCallback(() => fetchHistory(server.id, period), [server.id, period]),
    period === "1h" ? 15000 : 60000,
  );
  const results = useMemo(
    () => (data?.range === period && data.server_id === server.id ? calculate(data, period) : null),
    [data, period, server.id],
  );
  const latest = results?.rows.at(-1);
  const series = [
    {
      field: "rx",
      label: "Modtaget",
      Icon: ArrowDown,
      total: results?.rxBytes,
      color: "var(--sea, #079e8d)",
    },
    { field: "tx", label: "Sendt", Icon: ArrowUp, total: results?.txBytes, color: "var(--purple, #7661e5)" },
  ] as const;
  const tick = { fontSize: 11, fill: "var(--muted)" };
  return (
    <>
      <header className="atg-line">
        <p className="atg-meta">
          <span className={"pill " + (server.online ? "good" : "muted")}>
            <i />
            {server.online ? "Online" : "Offline"}
          </span>
          <strong>{serverLabel(server)}</strong>
          {latest && (
            <>
              Sidste måling{" "}
              {new Date(latest.t).toLocaleString("da-DK", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </>
          )}
        </p>
        <div className="segmented" role="group" aria-label="Periode for agenttrafik">
          {(Object.keys(periods) as ChartRange[]).map((range) => (
            <button type="button" key={range} aria-pressed={period === range} onClick={() => choose(range)}>
              {periods[range]}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <button type="button" className="quiet bad" onClick={refresh}>
          Kunne ikke hente historik · Prøv igen
        </button>
      )}
      {!results && !error && <p role="status">Henter trafikmålinger…</p>}
      {results && !results.duration && <p>Der mangler sammenhængende målinger i perioden.</p>}
      {results && results.duration > 0 && (
        <>
          <ul className="atg-stats">
            {series.map(({ field, label, Icon, total, color }) => {
              const recent = latest?.[field];
              return (
                <li key={field}>
                  <span>
                    <Icon size={16} color={color} />
                    {label}
                  </span>
                  <strong>{volume(total ?? 0)}</strong>
                  {recent != null && <small>Seneste interval · {rate(recent)}</small>}
                </li>
              );
            })}
          </ul>
          <div className="atg-graph" role="img" aria-label={"Trafik på " + serverLabel(server) + " i Mbit/s"}>
            <ResponsiveContainer width="100%" height={194}>
              <AreaChart data={results.rows} margin={{ top: 8, right: 12, left: 0, bottom: 2 }}>
                <defs>
                  {series.map(({ field, color }) => (
                    <linearGradient key={field} id={id + field} x1="0" x2="0" y1="0" y2="1">
                      <stop stopColor={color} stopOpacity=".23" />
                      <stop offset="1" stopColor={color} stopOpacity=".015" />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid stroke="var(--line)" strokeDasharray="4 4" vertical={false} />
                <XAxis
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  dataKey="t"
                  ticks={results.rows
                    .filter((_, n) => n % Math.ceil(results.rows.length / 7) === 0)
                    .map((p) => p.t)}
                  tickFormatter={(t) => formatChartTick(new Date(t).toISOString(), period)}
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={20}
                  tickMargin={8}
                />
                <YAxis
                  width={48}
                  tick={tick}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={7}
                  tickFormatter={(n) => decimal(n, 4)}
                />
                <Tooltip
                  labelFormatter={(t) => new Date(Number(t)).toLocaleString("da-DK")}
                  formatter={(v) => rate(Number(v))}
                  contentStyle={{
                    background: "var(--surface)",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                {series.map(({ field, color, label }) => (
                  <Area
                    key={field}
                    name={label}
                    dataKey={field}
                    type="linear"
                    stroke={color}
                    strokeWidth={2}
                    fill={"url(#" + id + field + ")"}
                    isAnimationActive={false}
                    dot={results.rows.length - results.gaps < 4}
                    activeDot={{ r: 4 }}
                    connectNulls={false}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <footer className="atg-line">
            <p>
              Gennemsnit pr. interval i Mbit/s · {decimal(results.duration / 60, 1)} min. målt
              {results.gaps > 0 && " · Huller og nulstillinger er udeladt"}
            </p>
            <button className="button" type="button" onClick={() => download(results.rows, period)}>
              <Download />
              Hent CSV
            </button>
          </footer>
        </>
      )}
    </>
  );
}

function AgentPicker({ mac, name }: Props) {
  const key = "officelab.network.agent." + mac;
  const [saved, setSaved] = useState(() => {
    try {
      return mac ? localStorage.getItem(key) || "" : "";
    } catch {
      return "";
    }
  });
  const [temporary, setTemporary] = useState(false);
  const [selection, select] = useState("");
  const { data: servers, error, refresh } = usePolling(fetchServers, 30000);
  const source = mac ? saved : selection || servers?.find((s) => s.online)?.id || servers?.[0]?.id;
  const server = servers?.find((s) => s.id === source);
  function bind(id: string) {
    try {
      if (id) localStorage.setItem(key, id);
      else localStorage.removeItem(key);
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
    setSaved(id);
    select("");
  }
  return (
    <section className="atg">
      <header className="atg-line">
        <h3>{mac ? "Trafik via OfficeLab-agent" : "Trafik pr. maskine"}</h3>
        {mac && saved ? (
          <button type="button" className="button" onClick={() => bind("")}>
            <Unlink />
            Fjern tilknytning
          </button>
        ) : servers?.length ? (
          <div className="atg-picker">
            <select
              aria-label="Vælg OfficeLab-agent"
              value={mac ? selection : source || ""}
              onChange={(e) => select(e.target.value)}
            >
              {mac && <option value="">Vælg agent…</option>}
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {serverLabel(s)} · {s.id}
                  {!s.online && " (offline)"}
                </option>
              ))}
            </select>
            {mac && (
              <button
                className="button"
                type="button"
                disabled={!servers.some((s) => s.id === selection)}
                onClick={() => bind(selection)}
              >
                <Link2 />
                Tilknyt
              </button>
            )}
          </div>
        ) : null}
      </header>
      {mac && !saved ? (
        <p>
          Routeren viser ikke byte pr. enhed. Hvis {name || "enheden"} kører en OfficeLab-agent, kan du
          tilknytte den her. Valget gemmes kun i denne browser.
        </p>
      ) : (
        <p>
          OfficeLab-agenten måler maskinens samlede trafik, inklusive lokal trafik.
          {mac && " Tilknytningen er valgt manuelt i denne browser."}
        </p>
      )}
      {temporary && <p className="warn">Browseren kunne ikke gemme valget.</p>}
      {error && (
        <button type="button" className="quiet bad" onClick={refresh}>
          Kunne ikke hente maskiner · Prøv igen
        </button>
      )}
      {!servers && !error && <p role="status">Henter maskiner…</p>}
      {servers && !servers.length && <p>Ingen OfficeLab-agenter er registreret.</p>}
      {servers && servers.length > 0 && source && !server && <p>Agenten er ikke længere tilgængelig.</p>}
      {server && <History key={server.id} server={server} />}
    </section>
  );
}

export default function AgentTraffic(props: Props) {
  return <AgentPicker key={props.mac || "standalone"} {...props} />;
}
