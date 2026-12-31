import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  Clock3,
  Gauge,
  LockKeyhole,
  Radio,
  Save,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { authenticatedFetch } from "../auth/session";
import { usePolling } from "../usePolling";
import AgentTraffic from "./AgentTraffic";
import "./networkTools.css";
import { Actions, type Rules, type DiscordStatus } from "./NetworkActions";

export type Device = {
  vendor?: string;
  mac: string;
  ip: string;
  name: string;
  kind: string;
  speed: number | null;
  signal: number | null;
  link: string;
  guest: number;
  online: number;
  first: number;
  last: number;
};
type Fixed = { mac: string; ip: string; name: string };
type Lease = { mac: string; ip: string; expires?: string };
type Dhcp = {
  enabled: boolean;
  first: string;
  last: string;
  minutes: number;
  maxLength: number;
  t: number;
  fixed: Fixed[];
  leases: Lease[];
};
type Labels = { alias: string; trusted: number; watch: number };
type Change = { id: number; t: number; mac: string; old: string | null; new: string | null; outcome: string };
type Manage = {
  policies?: Rules;
  discord?: DiscordStatus;
  canEdit: boolean;
  dhcp?: Dhcp;
  labels: Record<string, Labels>;
  audit: Change[];
};
type Context = { devices: Device[]; manage: Manage | null; live: boolean; pc?: string; refresh: () => void };
export type Tab = "device" | "traffic" | "address" | "rules";
type Open = (mac: string, tab: Tab) => void;
type Settings = { ipAddress: string; description: string; macAddress: string };
type Preview = {
  token: string;
  mac: string;
  current: string | null;
  old: Settings | null;
  new: Settings | null;
};
type Point = { t: number; rx: number | null; tx: number | null; speed: number | null; signal: number | null };
type HistoryData = {
  scope: "pc" | "peer";
  points: Point[];
  observed: number;
  connections: number | null;
  received: number | null;
  sent: number | null;
};
const fmt = (n: number | null, digits = 2) =>
  n == null ? "–" : n.toLocaleString("da-DK", { maximumFractionDigits: digits });
const when = (t: number) =>
  new Date(t * 1000).toLocaleString("da-DK", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const expiry = (lease?: Lease) =>
  lease?.expires && Number.isFinite(Date.parse(lease.expires)) ? when(Date.parse(lease.expires) / 1000) : "–";
const suffix = (ip: string) => Number(ip.split(".").at(-1));
const nowValid = (dhcp?: Dhcp) => dhcp?.enabled && Math.abs(Date.now() / 1000 - dhcp.t) < 90;
const trouble = (e: unknown) => (e instanceof Error ? e.message : "Kunne ikke kontakte måleren.");
const reference = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-]+/g, "-")
    .slice(0, 63)
    .replace(/^-+|-+$/g, "") || "Enhed";

async function get<T>(path: string, body?: object): Promise<T> {
  const res = await authenticatedFetch("/api/network/" + path, body);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw new Error(
      typeof data?.detail === "string" ? data.detail : "Handlingen kunne ikke bekræftes. Kontrollér status.",
    );
  return data;
}
const loadManage = () => get<Manage>("manage");
export function useTools() {
  return usePolling(loadManage, 15000);
}

export function IPPanel({ ctx, open }: { ctx: Context; open: Open }) {
  const d = ctx.manage?.dhcp;
  if (!d?.enabled)
    return <p className="nt-empty">{d ? "DHCP er slået fra." : "Afventer DHCP-data fra routeren."}</p>;
  const prefix = d.first.slice(0, d.first.lastIndexOf(".") + 1);
  const addresses = Array.from(
    { length: Math.max(0, Math.min(254, suffix(d.last) - suffix(d.first) + 1)) },
    (_, i) => prefix + (suffix(d.first) + i),
  );
  const rows = addresses.map((ip) => {
    const f = d.fixed.find((x) => x.ip === ip);
    const l = d.leases.find((x) => x.ip === ip);
    const a = ctx.devices.find((x) => x.ip === ip && x.online);
    const mac = f?.mac || l?.mac || a?.mac;
    const client = ctx.devices.find((x) => x.mac === mac);
    const name = mac && (ctx.manage?.labels[mac]?.alias || f?.name || client?.name || mac);
    const conflict = new Set([f?.mac, l?.mac, a?.mac].filter(Boolean)).size > 1;
    return {
      ip,
      mac,
      client,
      name,
      f,
      l,
      conflict,
      state: conflict ? "conflict" : f ? "fixed" : l ? "lease" : a ? "seen" : "free",
    };
  });
  const count = rows.filter((x) => !x.mac).length;
  return (
    <div className="nx-ip">
      <div className="nx-row">
        <div>
          <h3>
            DHCP · {d.first} – {d.last}
          </h3>
          <p>
            {addresses.length} adresser · Lejetid {fmt(d.minutes / 60)} timer · Hentet {when(d.t)}
          </p>
        </div>
        <span className="pill muted">{count} uden kendt tildeling</span>
      </div>
      {!nowValid(d) && <p className="warn">Viser sidste kendte tildelinger. Afventer routeren.</p>}
      <div className="nx-legend">
        {[
          ["fixed", d.fixed.length + " reserverede"],
          ["lease", d.leases.length + " lejemål"],
          ["seen", "Aktiv uden lejemål"],
          ["free", "Uden kendt tildeling"],
          ["conflict", "Konflikt"],
        ].map(([k, v]) => (
          <span key={k}>
            <i className={"nx-" + k} />
            {v}
          </span>
        ))}
      </div>
      <div className="nx-grid">
        {rows.map((x) => (
          <button
            key={x.ip}
            title={x.ip + " · " + (x.name || "Ingen kendt tildeling")}
            className={"nx-" + x.state}
            disabled={!x.mac || (!x.client && !x.f)}
            onClick={() => x.mac && open(x.mac, "address")}
          >
            {suffix(x.ip)}
          </button>
        ))}
      </div>
      <p>
        Vælg en farvet adresse for at administrere den. En grå adresse kan være i brug af en enhed med manuel
        IP.
      </p>
      <div className="nx-addresses">
        {rows
          .filter((x) => x.mac)
          .map((x) => (
            <button key={x.ip} onClick={() => x.mac && open(x.mac, "address")} disabled={!x.client && !x.f}>
              <span>
                <i className={"nx-" + x.state} />
                {x.ip}
              </span>
              <b>{x.name}</b>
              <span>{x.mac}</span>
              <span>
                {x.conflict
                  ? "Mulig konflikt"
                  : x.f
                    ? "Reserveret"
                    : x.l
                      ? "Udløber " + expiry(x.l)
                      : "Aktiv"}
              </span>
              {(x.client || x.f) && <ChevronRight size={16} />}
            </button>
          ))}
      </div>
    </div>
  );
}

function Reservation({
  ctx,
  d,
  mac,
  fixed,
  lease,
}: {
  ctx: Context;
  d?: Device;
  mac: string;
  fixed?: Fixed;
  lease?: Lease;
}) {
  const pool = ctx.manage?.dhcp;
  const [ip, setIp] = useState(fixed?.ip || d?.ip || "");
  const [description, setDescription] = useState(
    fixed?.name || reference(ctx.manage?.labels[mac]?.alias || d?.name || "Enhed"),
  );
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const ready = !!(ctx.live && ctx.manage?.canEdit && nowValid(pool));
  async function submit(action: "preview" | "release" | "apply") {
    if (!ready || pending) return;
    setError("");
    setPending(true);
    try {
      if (action === "apply" && preview) {
        await get("manage", { action, token: preview.token, confirm: true });
        setDone(
          preview.new
            ? "Reservationen er gemt og kontrolleret på routeren."
            : "Reservationen er fjernet og kontrolleret på routeren.",
        );
        setPreview(undefined);
        ctx.refresh();
      } else if (action !== "apply") {
        setPreview(
          await get<Preview>(
            "manage",
            action === "release" ? { action, mac } : { action, mac, ip, description },
          ),
        );
      }
    } catch (e) {
      setError(trouble(e));
      setPreview(undefined);
      ctx.refresh();
    } finally {
      setPending(false);
    }
  }
  if (done)
    return (
      <section className="nx-box">
        <h3 className="good">{done}</h3>
        <p>
          Enheden får den nye tildeling, næste gang den fornyer sit DHCP-lejemål. Det kan ofte fremskyndes ved
          at forbinde enheden igen.
        </p>
      </section>
    );
  return (
    <section className="nx-box">
      <h3>Fast IP via DHCP</h3>
      <p>Routeren reserverer adressen til denne MAC-adresse. Enheden skal bruge automatisk IP-tildeling.</p>
      <div className="nx-facts">
        <span>
          Nuværende IP<b>{d?.online ? d.ip : "Offline"}</b>
        </span>
        <span>
          Reserveret IP<b>{fixed?.ip || "Ingen"}</b>
        </span>
        <span>
          Lejemål udløber<b>{expiry(lease)}</b>
        </span>
      </div>
      {preview ? (
        <div className="nx-confirm">
          <h3>
            {preview.new ? (preview.old ? "Ændr reservation?" : "Opret reservation?") : "Fjern reservation?"}
          </h3>
          <span>{mac}</span>
          <div className="nx-flex">
            <strong>{preview.old?.ipAddress || "Automatisk"}</strong>
            <ArrowRight size={16} />
            <strong>{preview.new?.ipAddress || "Automatisk"}</strong>
          </div>
          {preview.new && <p>Navn på routeren · {preview.new.description}</p>}
          <p>
            Ændringen kan påvirke forbindelsen ved næste DHCP-fornyelse. Bekræft inden for 90 sekunder. Undgå
            samtidige ændringer i Linksys.
          </p>
          <div className="nx-flex">
            <button className="button" disabled={pending} onClick={() => setPreview(undefined)}>
              Annuller
            </button>
            <button
              className={"button " + (preview.new ? "nx-primary" : "nx-danger")}
              onClick={() => submit("apply")}
              disabled={!ready || pending}
            >
              {pending ? "Kontrollerer…" : preview.new ? "Bekræft og gem" : "Bekræft fjernelse"}
            </button>
          </div>
        </div>
      ) : (
        <>
          {pool?.enabled && (
            <p>
              Tilladt interval · {pool.first} – {pool.last}
            </p>
          )}
          {!ready ? (
            <p className="warn">
              {!ctx.manage?.canEdit ? "Kræver operatøradgang." : "Afventer aktuelle data fra routeren."}
            </p>
          ) : d?.guest ? (
            <p>Gæsteenheder kan ikke tildeles en fast IP her.</p>
          ) : !fixed && !d?.online ? (
            <p>Enheden skal være online for at oprette en reservation.</p>
          ) : (
            <>
              <label>
                Navn på routeren
                <input
                  maxLength={pool?.maxLength || 63}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={pending}
                />
              </label>
              <label>
                IP-adresse
                <input
                  inputMode="decimal"
                  maxLength={15}
                  value={ip}
                  onChange={(e) => setIp(e.target.value)}
                  disabled={pending || d?.ip === ctx.pc}
                />
              </label>
              {d?.ip === ctx.pc && <p>Måle-pc’ens adresse kan låses, men den kan ikke flyttes her.</p>}
              <div className="nx-flex">
                <button
                  className="button nx-primary"
                  disabled={pending || !description || !ip}
                  onClick={() => submit("preview")}
                >
                  <LockKeyhole />
                  Gennemgå reservation
                </button>
                {fixed && d?.ip !== ctx.pc && (
                  <button className="button nx-danger" disabled={pending} onClick={() => submit("release")}>
                    Fjern reservation…
                  </button>
                )}
              </div>
              {pending && <p role="status">Kontrollerer adressen hos routeren…</p>}
            </>
          )}
        </>
      )}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function PeerGraph({ data, signal }: { data: HistoryData; signal: boolean }) {
  const fields = signal
    ? [["signal", "Signal", "var(--accent)"]]
    : [
        ["rx", "Modtaget", "var(--sea)"],
        ["tx", "Sendt", "var(--purple)"],
      ];
  const unit = signal ? "dB" : "Mbit/s";
  const tick = { fontSize: 11, fill: "var(--muted)" };
  if (signal && !data.points.some((x) => x.signal != null)) return null;
  if (!signal && !data.observed)
    return <p>Der er endnu ingen sammenhængende trafikmålinger for denne periode.</p>;
  return (
    <>
      <div className="nx-flex">
        {fields.map(([k, label, color]) => (
          <span key={k} className="nx-key">
            <i style={{ background: color }} />
            {label}
          </span>
        ))}
        {unit}
      </div>
      <div className="nx-plot">
        <ResponsiveContainer width="100%" height={162}>
          <LineChart data={data.points} margin={{ top: 8, left: 0, right: 16, bottom: 3 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={tick}
              width={47}
              domain={signal ? ["auto", "auto"] : [0, "auto"]}
              tickFormatter={(v) => fmt(v, 4)}
            />
            <XAxis
              dataKey="t"
              tickFormatter={(t) => when(t).slice(-5)}
              minTickGap={20}
              axisLine={false}
              tickLine={false}
              tick={tick}
            />
            <Tooltip
              labelFormatter={(v) => when(Number(v))}
              formatter={(v) => fmt(Number(v), 5) + " " + unit}
              contentStyle={{
                background: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: 10,
              }}
            />
            {fields.map(([k, label, color]) => (
              <Line
                key={k}
                dataKey={k}
                name={label}
                stroke={color}
                strokeWidth={2}
                dot={data.points.length < 5}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

function LocalHistory({ mac, signal }: { mac: string; signal: boolean }) {
  const [period, choose] = useState("1h");
  const { data, error } = usePolling(
    useCallback(() => get<HistoryData>("history", { mac, period }), [mac, period]),
    15000,
  );
  if (signal && data && !data.points.some((x) => x.signal != null) && period === "1h") return null;
  return (
    <section className="nx-box">
      <div className="nx-row">
        <h3>
          {signal
            ? "Wi-Fi-signal"
            : !data
              ? "Lokal trafik"
              : data.scope === "pc"
                ? "Måle-pc’ens netkort"
                : "TCP-trafik med måle-pc’en"}
        </h3>
        <div className="segmented">
          {[
            ["1h", "1 t"],
            ["24h", "24 t"],
            ["7d", "7 d"],
          ].map(([key, title]) => (
            <button key={key} aria-pressed={key === period} onClick={() => choose(key)}>
              {title}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="bad">Historik kunne ikke hentes.</p>}
      {data && !signal && (
        <>
          <p>
            {data.scope === "pc"
              ? "Trafik på det kablede netkort, inklusive lokal trafik."
              : "Kun direkte IPv4 TCP-forbindelser til måle-pc’en, som ses mindst to gange med fem sekunders mellemrum. Kortvarige forbindelser, UDP og enhedens øvrige internettrafik er ikke med."}
          </p>
          <div className="nx-facts">
            <span>
              Modtaget på pc<b>{data.received == null ? "–" : fmt(data.received, 4) + " MB"}</b>
            </span>
            <span>
              Sendt fra pc<b>{data.sent == null ? "–" : fmt(data.sent, 4) + " MB"}</b>
            </span>
            {data.scope === "peer" && (
              <span>
                Forbindelser nu<b>{data.connections ?? "–"}</b>
              </span>
            )}
          </div>
        </>
      )}
      {data ? <PeerGraph data={data} signal={signal} /> : !error && <p>Henter målinger…</p>}
    </section>
  );
}

function ClientSettings({ ctx, device: d }: { ctx: Context; device: Device }) {
  const label = ctx.manage?.labels[d.mac];
  const [alias, setAlias] = useState(label?.alias || "");
  const [trusted, trust] = useState(!!label?.trusted);
  const [watch, toggle] = useState(!!label?.watch);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function act(action: "label" | "ping") {
    setBusy(true);
    setMessage("");
    try {
      if (action === "label") {
        await get("manage", { action, mac: d.mac, alias, trusted, watch });
        ctx.refresh();
        setMessage("Enheden er gemt i OfficeLab.");
      } else {
        const reply = await get<{ ip: string; latency: number | null }>("manage", { action, mac: d.mac });
        setMessage(
          reply.latency == null
            ? "Intet svar fra " + reply.ip + ". Enheden kan afvise ping."
            : reply.ip + " svarede på " + fmt(reply.latency, 3) + " ms.",
        );
      }
    } catch (e) {
      setMessage(trouble(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="nx-box">
      <div className="nx-row">
        <h3>Enhedsoplysninger</h3>
        {ctx.manage?.canEdit && d.ip !== ctx.pc && !!d.online && !d.guest && (
          <button className="button" disabled={busy || !ctx.live} onClick={() => act("ping")}>
            <Activity />
            Test ping
          </button>
        )}
      </div>
      <p className="na-vendor">
        Netkort · {d.vendor || "Ukendt producent"} {d.vendor && "(ifølge IEEE)"}
      </p>
      <div className="nx-facts">
        <span>
          IP-adresse<b>{d.ip || "–"}</b>
        </span>
        <span>
          Linkhastighed<b>{d.speed ? fmt(d.speed) + " Mbit/s" : "–"}</b>
        </span>
        <span>
          Signal<b>{d.signal == null ? "–" : d.signal + " dB"}</b>
        </span>
        <span>
          Først set<b>{when(d.first)}</b>
        </span>
        <span>
          Sidst set<b>{when(d.last)}</b>
        </span>
        <span>
          Forbindelse
          <b>
            {d.link === "LAN" ? "Kabel" : d.link.replace("GHz", " GHz")}
            {d.guest ? " · Gæst" : ""}
          </b>
        </span>
      </div>
      {ctx.manage?.canEdit && (
        <>
          <label>
            Navn i OfficeLab
            <input
              value={alias}
              onChange={(e) => {
                setAlias(e.target.value);
                setMessage("");
              }}
              maxLength={48}
              placeholder={d.name}
            />
          </label>
          <label>
            <input type="checkbox" checked={trusted} onChange={(e) => trust(e.target.checked)} />
            Markér som kendt enhed
          </label>
          <label>
            <input type="checkbox" checked={watch} onChange={(e) => toggle(e.target.checked)} />
            Vis advarsel i Netværk, når enheden er offline
          </label>
          <div>
            <button className="button nx-primary" onClick={() => act("label")} disabled={busy}>
              <Save />
              Gem i OfficeLab
            </button>
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function Inspector({
  ctx,
  mac,
  initial,
  close,
}: {
  ctx: Context;
  mac: string;
  initial: Tab;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, go] = useState(initial);
  const d = ctx.devices.find((x) => x.mac === mac);
  const fixed = ctx.manage?.dhcp?.fixed.find((x) => x.mac === mac);
  const lease = ctx.manage?.dhcp?.leases.find((x) => x.mac === mac);
  const title = ctx.manage?.labels[mac]?.alias || d?.name || fixed?.name || "Enhed";
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="nx-drawer"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      aria-label={title}
    >
      <div className="nx-inner">
        <header>
          <div className="nx-row">
            <div className="nx-name">
              <h2>{title}</h2>
              <p>
                {mac} · {d?.online && ctx.live ? "Online" : d && ctx.live ? "Offline" : "Senest registreret"}
              </p>
            </div>
            <button aria-label="Luk" className="icon-btn" onClick={close}>
              <X />
            </button>
          </div>
          <div className="nx-nav">
            {d && (
              <>
                <button aria-pressed={tab === "device"} onClick={() => go("device")}>
                  <Radio />
                  Detaljer
                </button>
                <button aria-pressed={tab === "traffic"} onClick={() => go("traffic")}>
                  <Gauge />
                  Trafik
                </button>
              </>
            )}
            <button aria-pressed={tab === "address"} onClick={() => go("address")}>
              <LockKeyhole />
              Fast IP
            </button>
            {d && (
              <button aria-pressed={tab === "rules"} onClick={() => go("rules")}>
                <SlidersHorizontal />
                Styring
              </button>
            )}
          </div>
        </header>
        <div className="nx-body">
          {tab === "device" && d && (
            <>
              <ClientSettings ctx={ctx} device={d} />
              {d.link !== "LAN" && <LocalHistory mac={mac} signal />}
            </>
          )}
          {tab === "traffic" && d && (
            <>
              <LocalHistory mac={mac} signal={false} />
              <section className="nx-box">
                <AgentTraffic mac={mac} name={d.name} />
              </section>
            </>
          )}
          {tab === "rules" && d && (
            <Actions
              mac={mac}
              name={title}
              own={d.ip === ctx.pc}
              online={!!d.online}
              guest={!!d.guest}
              live={ctx.live}
              canEdit={!!ctx.manage?.canEdit}
              rules={ctx.manage?.policies}
              refresh={ctx.refresh}
            />
          )}
          {tab === "address" && <Reservation ctx={ctx} mac={mac} d={d} fixed={fixed} lease={lease} />}
        </div>
      </div>
    </dialog>
  );
}

export function Watch({ ctx, open }: { ctx: Context; open: Open }) {
  const watched = ctx.devices.filter((d) => !d.online && ctx.manage?.labels[d.mac]?.watch);
  if (!ctx.live || !watched.length) return null;
  return (
    <div className="nx-watch" role="status">
      <Radio size={16} />
      Offline{" "}
      {watched.map((d) => (
        <button key={d.mac} onClick={() => open(d.mac, "device")}>
          {ctx.manage?.labels[d.mac].alias || d.name}
        </button>
      ))}
    </div>
  );
}

export function Audit({ audit }: { audit: Change[] }) {
  return (
    <>
      {audit.map((a) => (
        <div key={a.id}>
          <Clock3 size={15} />
          <span>{when(a.t)}</span>
          <b>DHCP · {a.mac}</b>
          <span>
            {a.old || "Automatisk"} → {a.new || "Automatisk"}
          </span>
          {a.outcome === "verified" ? (
            <span className="good">Bekræftet</span>
          ) : (
            <span className="warn">Ikke bekræftet</span>
          )}
        </div>
      ))}
    </>
  );
}
