import { useLocation, useNavigate } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Map as MapIcon,
  Gauge,
  CirclePause,
  Zap,
  ArrowDown,
  ArrowUp,
  Cable,
  ShieldCheck,
  LockKeyhole,
  EthernetPort as NetworkIcon,
  ChevronRight,
  Clock3,
  Cpu,
  Globe,
  History,
  Info,
  Laptop,
  Monitor,
  Network,
  RefreshCw,
  Router,
  Search,
  Smartphone,
  Tv,
  Wifi,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { authenticatedFetch } from "../auth/session";
import { Notice, stamp, time } from "../components/Controls";
import { usePolling } from "../usePolling";
import "./network.css";
import AgentTraffic from "./AgentTraffic";
import { Audit, Inspector, IPPanel, Watch, useTools, type Device, type Tab } from "./NetworkTools";
import NetworkMap from "./NetworkMap";
import NetworkHealth from "./NetworkHealth";
import { Alerts } from "./NetworkActions";

type Value = number | null;
type Recent = { t: number; rx: Value; tx: Value; lan: Value; wan: Value };
type Sample = Recent & { down: Value; up: Value };
type Equipment = {
  t: number;
  model: string;
  name: string;
  gw: string;
  firmware: string;
  pc: string;
  hostname: string;
  iface: string;
  speed: number;
  wan: string;
  wanType: string;
  uptime?: number;
};
const descriptions = {
  paused: "Internet sat på pause",
  resumed: "Internet genoptaget",
  prioritized: "Høj prioritet aktiveret",
  normalized: "Høj prioritet fjernet",
  unconfirmed: "Ændring ikke bekræftet · kontrollér routeren",
  start: "Overvågning startet",
  join: "Forbundet igen",
  leave: "Afbrudt",
  new: "Ny enhed registreret",
  up: "Svar fra 1.1.1.1 igen",
  down: "Tre målinger uden svar fra 1.1.1.1",
};
type LogEntry = {
  id: number;
  kind: keyof typeof descriptions;
  mac: string | null;
  name: string | null;
  t: number;
};
type Report = {
  period: Period;
  points: Sample[];
  recent: Recent[];
  devices: Device[];
  router?: Equipment;
  events: LogEntry[];
  network: boolean;
  reach?: boolean;
  error?: string;
  n: number;
  replies: number;
  received: Value;
  sent: Value;
  step: number;
};
const periods = { "5m": "5 min", "1h": "1 t", "24h": "24 t", "7d": "7 d" };
type Period = keyof typeof periods;
const views = {
  pc: { name: "Pc-trafik", unit: "Mbit/s", keys: ["rx", "tx"], labels: ["Download", "Upload"] },
  delay: { name: "Svartid", unit: "ms", keys: ["wan", "lan"], labels: ["Internet", "Router"] },
  router: { name: "Routertællere", unit: "Mbit/s", keys: ["down", "up"], labels: ["Modtaget", "Sendt"] },
} as const;
type View = keyof typeof views;
const number = (v: Value, digits = 2) =>
  v == null ? "–" : v.toLocaleString("da-DK", { maximumFractionDigits: digits });
const timestamp = (t: number) => stamp(new Date(t * 1000).toISOString());
const duration = (s?: number) =>
  s == null
    ? "–"
    : [
        Math.floor(s / 86400) + " d",
        (Math.floor(s / 3600) % 24) + " t",
        (Math.floor(s / 60) % 60) + " min",
      ].join(" ");
const amount = (v: Value) => (v == null ? "–" : v >= 1000 ? number(v / 1000) + " GB" : number(v, 1) + " MB");
const wireless = (d: Device) => d.link !== "?" && d.link !== "LAN";
const medium = (d: Device) =>
  d.link === "?"
    ? "Ukendt"
    : d.link === "LAN"
      ? "Kabel"
      : d.link === "Wi-Fi"
        ? "Wi-Fi"
        : "Wi-Fi · " + d.link.replace("GHz", " GHz").replace(".", ",");
const styles = ["var(--sea)", "var(--purple)"];

function Spark({ values, id }: { values: Value[]; id: string }) {
  const clean = values.filter((x): x is number => x != null);
  if (clean.length < 2) return null;
  const min = Math.min(...clean) * 0.92,
    scale = Math.max(0.001, Math.max(...clean) - min);
  const paths: string[][] = [];
  values.forEach((v, i) => {
    if (v == null) return;
    if (!i || values[i - 1] == null) paths.push([]);
    paths[paths.length - 1].push(
      ((i * 104) / (values.length - 1)).toFixed(1) + "," + (37 - ((v - min) * 33) / scale).toFixed(1),
    );
  });
  return (
    <svg className="nt-spark" viewBox="0 0 106 44" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".23" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {paths.map((p, i) => (
        <g key={i}>
          <polygon
            points={p[0].split(",")[0] + ",44 " + p.join(" ") + " " + p[p.length - 1].split(",")[0] + ",44"}
            fill={"url(#" + id + ")"}
          />
          <polyline
            points={p.join(" ")}
            fill="none"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.85"
          />
        </g>
      ))}
    </svg>
  );
}

function Summary({ data, fresh, live }: { data: Report; fresh: boolean; live: boolean }) {
  const latest = data.recent[data.recent.length - 1];
  const devices = data.devices.filter((d) => d.online);
  const metrics = [
    ["rx", "Download", ArrowDown, "Mbit/s", data.router?.hostname || "Pc"],
    ["tx", "Upload", ArrowUp, "Mbit/s", data.router?.hostname || "Pc"],
    ["wan", "Svartid", Activity, "ms", "1.1.1.1"],
  ] as const;
  return (
    <div className="nt-metrics">
      {metrics.map(([key, label, Icon, unit, source]) => (
        <section key={key} className={"panel nt-metric nt-" + key}>
          <div className="nt-label">
            <i>
              <Icon size={18} />
            </i>
            {label}
            {key !== "wan" && <span className="nt-pc"> · pc</span>}
            <small>{source}</small>
          </div>
          <div className="nt-value">
            <strong>{fresh ? number(latest[key]) : "–"}</strong>
            {unit}
            <Spark id={"nt-" + key} values={data.recent.map((x) => x[key])} />
          </div>
        </section>
      ))}
      <section className="panel nt-metric nt-dev">
        <div className="nt-label">
          <i>
            <Network size={18} />
          </i>
          Enheder
        </div>
        <div className="nt-value">
          <strong>{live ? devices.length : "–"}</strong>online
          {live && (
            <div className="nt-mix">
              <span>
                <Wifi size={15} />
                {devices.filter(wireless).length}
              </span>
              <span>
                <Cable size={15} />
                {devices.filter((d) => d.link === "LAN").length}
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function Traffic({
  data,
  period,
  setPeriod,
  view,
  setView,
}: {
  data: Report;
  period: Period;
  setPeriod: (p: Period) => void;
  view: View;
  setView: (v: View) => void;
}) {
  const { keys, labels, unit } = views[view];
  const [hidden, hide] = useState<string>();
  const last = data.points[data.points.length - 1];
  const tick = (t: number) =>
    period === "7d" ? timestamp(t) : time(new Date(t * 1000)).slice(0, period === "5m" ? 8 : 5);
  const [a, b] = keys;
  return (
    <section className="panel nt-chart">
      <div className="nt-between">
        <h2>Netværksaktivitet</h2>
        <div className="segmented" role="group" aria-label="Periode">
          {(Object.keys(periods) as Period[]).map((p) => (
            <button key={p} aria-pressed={p === period} onClick={() => setPeriod(p)}>
              {periods[p]}
            </button>
          ))}
        </div>
      </div>
      <div className="nt-between nt-chart-tools">
        <div className="nt-series">
          {keys.map((k, i) => (
            <button key={k} aria-pressed={hidden !== k} onClick={() => hide(hidden === k ? undefined : k)}>
              <i style={{ background: styles[i] }} />
              {labels[i]}
            </button>
          ))}
          <span>{unit}</span>
        </div>
        <select aria-label="Måling" value={view} onChange={(e) => setView(e.target.value as View)}>
          {Object.entries(views).map(([v, obj]) => (
            <option key={v} value={v}>
              {obj.name}
            </option>
          ))}
        </select>
      </div>
      <div className="nt-plot" role="img" aria-label={views[view].name + " i " + unit}>
        {data.points.some((p) => p[a] != null || p[b] != null) ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                {styles.map((color, i) => (
                  <linearGradient id={"nt-fill" + i} key={i} x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor={color} stopOpacity=".25" />
                    <stop offset="1" stopColor={color} stopOpacity=".014" />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
              <XAxis
                type="number"
                domain={["dataMin", "dataMax"]}
                dataKey="t"
                tickFormatter={tick}
                ticks={data.points
                  .filter((_, i) => i % Math.max(1, Math.ceil(data.points.length / 7)) === 0)
                  .map((p) => p.t)}
                axisLine={false}
                tickLine={false}
                tickMargin={10}
                minTickGap={20}
                tick={{ fontSize: 11, fill: "var(--muted)" }}
              />
              <YAxis
                width={47}
                tickFormatter={(v) => number(v, 3)}
                axisLine={false}
                tickLine={false}
                tickMargin={10}
                tick={{ fontSize: 11, fill: "var(--muted)" }}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  fontSize: 12,
                }}
                labelFormatter={(v) =>
                  new Date(Number(v) * 1000).toLocaleString("da-DK", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })
                }
                formatter={(v) => number(Number(v), 3) + " " + unit}
              />
              {keys.map((k, i) => (
                <Area
                  key={k}
                  type="monotone"
                  dataKey={k}
                  name={labels[i]}
                  hide={hidden === k}
                  isAnimationActive={false}
                  stroke={styles[i]}
                  strokeWidth={2.2}
                  fill={"url(#nt-fill" + i + ")"}
                  dot={data.points.length < 3}
                  activeDot={{ r: 4 }}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="nt-empty">Ingen målinger i perioden.</div>
        )}
      </div>
      <div className="nt-caption">
        {view === "router" ? (
          <span>
            <Info size={15} />
            Tællerne følger ofte hinanden. De kan ikke skelne sikkert mellem download og upload.
          </span>
        ) : view === "delay" ? (
          <>
            <span>
              Uden svar fra 1.1.1.1{" "}
              <b>
                {data.n - data.replies} af {data.n}
              </b>
            </span>
            <span>
              Router <b>{number(last?.lan)} ms</b>
            </span>
          </>
        ) : (
          <>
            <span>
              <ArrowDown size={15} color={styles[0]} />
              Modtaget <b>{amount(data.received)}</b>
            </span>
            <span>
              <ArrowUp size={15} color={styles[1]} />
              Sendt <b>{amount(data.sent)}</b>
            </span>
          </>
        )}
        {view !== "router" && <span className="nt-count">{data.n.toLocaleString("da-DK")} målinger</span>}
      </div>
    </section>
  );
}

function Hardware({ r, live }: { r?: Equipment; live: boolean }) {
  return (
    <section className="panel nt-router">
      <div className="nt-between">
        <h2>Router</h2>
        <span className={"pill " + (live ? "good" : "warn")}>
          <i />
          {live ? "Online" : "Afventer svar"}
        </span>
      </div>
      <img alt="" src="/network-router.svg" />
      <h3>Linksys {r?.model}</h3>
      <div className="nt-specifics">
        <span>
          Lokal IP<b>{r?.gw || "–"}</b>
        </span>
        <span>
          WAN-oppetid<b>{duration(r?.uptime)}</b>
        </span>
        <span>
          Firmware<b>{r?.firmware || "–"}</b>
        </span>
      </div>
    </section>
  );
}

const deviceTabs = [
  ["clients", "Enheder", Network],
  ["map", "Kort", MapIcon],
  ["ip", "IP-adresser", NetworkIcon],
  ["traffic", "Trafik", Activity],
  ["health", "Forbindelse", Gauge],
  ["events", "Hændelser", History],
] as const;

function Devices({ data, live }: { data: Report; live: boolean }) {
  const poll = useTools();
  const ctx = {
    manage: poll.data,
    devices: data.devices,
    live: live && !poll.error,
    pc: data.router?.pc,
    refresh: poll.refresh,
  };
  const [picked, pick] = useState<{ mac: string; tab: Tab }>();
  const open = (mac: string, tab: Tab) => pick({ mac, tab });
  const location = useLocation();
  const navigate = useNavigate();
  const requested = new URLSearchParams(location.search).get("tab");
  const mode = deviceTabs.find(([key]) => key === requested)?.[0] ?? "clients";
  useEffect(() => {
    if (location.hash === "#netvaerk") document.getElementById("netvaerk")?.scrollIntoView();
  }, []);
  const [filter, setFilter] = useState("online");
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const matches = (s: string) => s.toLowerCase().includes(q);
  const labels = poll.data?.labels || {};
  const fixed = poll.data?.dhcp?.fixed || [];
  const policies = poll.data?.policies;
  const rows = data.devices.filter((d) => {
    const label = labels[d.mac];
    if (!matches([d.name, d.vendor, d.ip, d.mac, label?.alias].join(" "))) return false;
    switch (filter) {
      case "all":
        return true;
      case "offline":
        return !d.online;
      case "known":
        return !!label?.trusted;
      case "unknown":
        return !label?.trusted;
      case "watch":
        return !!label?.watch;
      case "rules":
        return policies?.pause?.managed.includes(d.mac) || policies?.priority?.managed.includes(d.mac);
      case "fixed":
        return fixed.some((r) => r.mac === d.mac);
      case "wifi":
        return d.online && wireless(d);
      case "lan":
        return d.online && d.link === "LAN";
      default:
        return d.online;
    }
  });
  const entries = data.events.filter((e) =>
    matches([e.name, e.mac, descriptions[e.kind], labels[e.mac || ""]?.alias].join(" ")),
  );
  const audit = (poll.data?.audit || []).filter((a) => matches([a.mac, a.old, a.new, "DHCP"].join(" ")));
  return (
    <section className="panel nt-list" id="netvaerk">
      <Watch ctx={ctx} open={open} />
      <div className="nt-between nt-listbar">
        <div className="nt-tabs">
          {deviceTabs.map(([v, label, Icon]) => (
            <button
              key={v}
              aria-pressed={mode === v}
              onClick={() => {
                navigate(
                  { search: "?tab=" + v, hash: "#netvaerk" },
                  { replace: true, preventScrollReset: true },
                );
                setText("");
              }}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>
        {(mode === "clients" || mode === "events") && (
          <div className="nt-filters">
            <label>
              <Search size={16} />
              <input
                type="search"
                value={text}
                aria-label={mode === "events" ? "Søg i hændelser" : "Søg i enheder"}
                title={mode === "clients" ? "Søg efter navn, IP, MAC eller producent" : undefined}
                placeholder={mode === "events" ? "Søg i hændelser" : "Søg i enheder"}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {mode === "clients" && (
              <select aria-label="Filtrér enheder" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="online">Forbundne</option>
                <option value="wifi">Wi-Fi</option>
                <option value="lan">Kabel</option>
                <option value="fixed">Med fast IP</option>
                <option value="known">Kendte</option>
                <option value="unknown">Ikke markeret</option>
                <option value="watch">Overvågede</option>
                <option value="rules">Med styringsregler</option>
                <option value="offline">Offline</option>
                <option value="all">Alle enheder</option>
              </select>
            )}
          </div>
        )}
      </div>
      {poll.error && (
        <p className="nx-status warn">
          Styringen svarer ikke.{" "}
          <button className="quiet" onClick={poll.refresh}>
            Prøv igen
          </button>
        </p>
      )}
      {mode === "map" && (
        <NetworkMap
          devices={data.devices.map((d) => ({
            ...d,
            alias: labels[d.mac]?.alias,
            trusted: !!labels[d.mac]?.trusted,
          }))}
          router={data.router}
          live={live}
          open={(mac) => open(mac, "device")}
        />
      )}
      {mode === "health" && <NetworkHealth canEdit={!!poll.data?.canEdit} />}
      {mode === "events" && (
        <Alerts discord={poll.data?.discord} canEdit={!!poll.data?.canEdit} refresh={poll.refresh} />
      )}
      {mode === "ip" && <IPPanel ctx={ctx} open={open} />}
      {mode === "traffic" && (
        <div className="nx-agent">
          <AgentTraffic />
        </div>
      )}
      {mode === "events" && (
        <div className="nt-log">
          <Audit audit={audit} />
          {entries.map((e) => (
            <div key={e.id}>
              <Clock3 size={15} />
              <span>{timestamp(e.t)}</span>
              <b>{descriptions[e.kind]}</b>
              {e.name && (
                <span>
                  {labels[e.mac || ""]?.alias || e.name} · {e.mac}
                </span>
              )}
            </div>
          ))}
          {!entries.length && !audit.length && (
            <div className="nt-empty">Ingen hændelser passer til søgningen.</div>
          )}
          <p className="nt-note">
            Op til 50 DHCP-ændringer og 200 forbindelseshændelser fra de seneste syv dage.
          </p>
        </div>
      )}
      {mode === "clients" && (
        <>
          <table>
            <thead>
              <tr>
                <th>Enhed</th>
                <th className="nt-ip">IP-adresse</th>
                <th className="nt-link">Forbindelse</th>
                <th className="nt-speed">Linkhastighed</th>
                <th>Status</th>
                <th aria-label="Detaljer" />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const Icon =
                  d.ip === ctx.pc
                    ? Laptop
                    : d.kind === "Mobile"
                      ? Smartphone
                      : d.kind === "MediaPlayer"
                        ? Tv
                        : d.kind === "Computer"
                          ? Monitor
                          : Cpu;
                const name = labels[d.mac]?.alias || d.name;
                const reserved = fixed.find((f) => f.mac === d.mac);
                return (
                  <tr key={d.mac} className="nt-record" onClick={() => open(d.mac, "device")}>
                    <td>
                      <button aria-haspopup="dialog">
                        <i>
                          <Icon size={17} />
                        </i>
                        <span>
                          <strong>{name}</strong>
                          <small title={d.vendor || undefined}>{d.vendor || "Ukendt producent"}</small>
                        </span>
                        {policies?.pause?.enabled && policies.pause.managed.includes(d.mac) && (
                          <CirclePause className="na-paused" size={15} aria-label="Internet på pause" />
                        )}
                        {policies?.priority?.enabled && policies.priority.managed.includes(d.mac) && (
                          <Zap className="na-priority" size={15} aria-label="Høj prioritet" />
                        )}
                        {!!labels[d.mac]?.trusted && (
                          <ShieldCheck className="good" size={15} aria-label="Kendt" />
                        )}
                      </button>
                    </td>
                    <td className="nt-ip">
                      {d.ip || "–"}{" "}
                      {reserved && (
                        <span title={"Reserveret · " + reserved.ip}>
                          <LockKeyhole size={13} />
                        </span>
                      )}
                    </td>
                    <td className="nt-link">
                      <span>
                        {wireless(d) ? <Wifi size={15} /> : d.link === "LAN" ? <Cable size={15} /> : null}
                        {medium(d)}
                      </span>
                    </td>
                    <td className="nt-speed">
                      {d.online && live && d.speed ? number(d.speed) + " Mbit/s" : "–"}
                    </td>
                    <td className="nt-state">
                      <span className={!live ? "warn" : d.online ? "good" : "muted"}>
                        <i />
                        {!live ? "Ukendt" : d.online ? "Online" : "Offline"}
                      </span>
                    </td>
                    <td>
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <div className="nt-empty">Ingen enheder passer til valget.</div>}
          <p className="nt-note">
            Vælg en enhed for at se trafik, reservere en IP-adresse eller styre internetadgang og prioritet.
            Producenten gælder netkortet. Linkhastigheden er den forhandlede hastighed til routeren.
          </p>
        </>
      )}
      {picked && (
        <Inspector
          key={picked.mac}
          ctx={ctx}
          mac={picked.mac}
          initial={picked.tab}
          close={() => pick(undefined)}
        />
      )}
    </section>
  );
}

export default function NetworkPage() {
  const [period, setPeriod] = useState<Period>("5m");
  const [view, setView] = useState<View>("pc");
  const load = useCallback(async (): Promise<Report> => {
    const response = await authenticatedFetch("/api/network/" + period);
    if (!response.ok) throw new Error();
    return { ...(await response.json()), period };
  }, [period]);
  const poll = usePolling(load, 5000);
  const [lastGood, save] = useState<Report | null>(null);
  useEffect(() => {
    if (poll.data) save(poll.data);
  }, [poll.data]);
  const d = poll.data ?? lastGood;
  const latest = d?.recent[d.recent.length - 1];
  const now = Date.now() / 1000;
  const fresh = !!(latest && Math.abs(now - latest.t) < 25 && d?.network && !poll.error);
  const live = !!(fresh && d?.router && !d.error && Math.abs(now - d.router.t) < 80);
  const reason = poll.error
    ? null
    : !d
      ? null
      : !d.network
        ? "Måle-pc’en er ikke på det forventede netværk."
        : !fresh
          ? "Målingerne er forsinkede. Seneste data vises."
          : d.error === "auth"
            ? "Routerens identitet eller adgangskode kunne ikke bekræftes. Måleren afventer genstart."
            : !live
              ? "Afventer nye oplysninger fra routeren. Senest kendte enheder vises."
              : null;
  return (
    <div className="stack nt">
      <div className="page-heading">
        <div>
          <h1>Netværk</h1>
          <div className="facts">
            <span className={fresh && latest?.wan != null ? "good" : "warn"}>
              <Globe size={15} />
              {!fresh
                ? "Afventer målinger"
                : latest?.wan != null
                  ? "Internet online"
                  : "Intet svar fra 1.1.1.1"}
            </span>
            {d?.router && (
              <span>
                <Router size={15} />
                {d.router.name}
              </span>
            )}
          </div>
        </div>
        <div className="refresh">
          <span>{latest ? "Målt " + time(new Date(latest.t * 1000)) : "Henter data…"}</span>
          <button
            className="icon-btn"
            title="Opdater nu"
            aria-label="Opdater nu"
            onClick={poll.refresh}
            disabled={poll.pending}
          >
            <RefreshCw className={poll.pending ? "spin" : ""} />
          </button>
        </div>
      </div>
      {(!d || poll.error) && <Notice poll={poll} />}
      {reason && (
        <div className="notice" role="status">
          <Info size={17} />
          {reason}
        </div>
      )}
      {d && (
        <>
          <Summary data={d} live={live} fresh={fresh} />
          <div className="nt-panels">
            <Traffic {...{ data: d, period: d.period, setPeriod, view, setView }} />
            <Hardware r={d.router} live={live} />
          </div>
          <Devices data={d} live={live} />
          <details className="nt-method">
            <summary>Om målingerne</summary>
            <p>
              Download og upload viser al trafik på {d.router?.hostname} ({d.router?.iface}), også lokal
              trafik. Grafen viser gennemsnit for op til den valgte periode. Manglende målinger tælles ikke
              med.
            </p>
            <p>
              Hvert femte sekund måles svartid til routeren og 1.1.1.1. Manglende svar fra ét mål kan skyldes
              filtrering. Enhedslisten opdateres cirka hvert 30. sekund fra Linksys. Den kan være forsinket.
            </p>
            <p>
              Routerens egne tællere steg begge ved en enkelt download. Brug dem kun som indikator for
              aktivitet. Enheder genkendes på MAC-adressen, som kan ændre sig. Historikken opbevares lokalt i
              syv dage.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
