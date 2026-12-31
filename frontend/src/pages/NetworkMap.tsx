import { useState } from "react";
import {
  Cable,
  ChevronDown,
  ChevronRight,
  Cpu,
  Globe,
  HelpCircle,
  Laptop,
  Monitor,
  Search,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
} from "lucide-react";
import type { Device } from "./NetworkTools";
import "./networkMap.css";

type Client = Device & { vendor?: string; alias?: string; trusted?: boolean };
type Props = {
  devices: Client[];
  router?: { name: string; model: string; gw: string; pc: string; wan: string };
  live: boolean;
  open: (mac: string) => void;
};

function connection(client: Client) {
  const { guest, link } = client;
  if (link === "LAN") return { name: "Kabel", style: "cable", Icon: Cable };
  if (!link || link === "?") return { name: "Ukendt forbindelse", style: "other", Icon: HelpCircle };
  const band = link === "Wi-Fi" ? "" : " " + link.replace(/\s*GHz/i, " GHz").replace(".", ",");
  return guest
    ? { name: "Gæstenet" + band, style: "guest", Icon: Wifi }
    : { name: "Wi-Fi" + band, style: "wifi", Icon: Wifi };
}

function ClientNode({ client, local, open }: { client: Client; local: boolean; open: Props["open"] }) {
  const name = client.alias || client.name;
  const Icon = local
    ? Laptop
    : client.kind === "MediaPlayer"
      ? Tv
      : client.kind === "Mobile"
        ? Smartphone
        : client.kind === "Computer"
          ? Monitor
          : Cpu;
  const caption = [client.ip || client.mac, local ? "Måle-pc" : client.vendor].filter(Boolean).join(" · ");
  return (
    <li className="nm-item">
      <button
        type="button"
        className="nm-client"
        onClick={() => open(client.mac)}
        title={[name, caption, client.ip ? client.mac : null].filter(Boolean).join(" · ")}
        aria-haspopup="dialog"
      >
        <span className="nm-icon">
          <Icon size={18} />
        </span>
        <span className="nm-id">
          <strong>{name}</strong>
          <small>{caption}</small>
        </span>
        {client.trusted && <ShieldCheck className="good" size={16} aria-label="Kendt enhed" />}
        {!!client.speed && (
          <span className="nm-speed" title="Linkhastighed">
            {client.speed.toLocaleString("da-DK")} Mbit/s
          </span>
        )}
        <ChevronRight className="muted" size={15} />
      </button>
    </li>
  );
}

function Branch({ members, pc, open }: { members: Client[]; pc?: string; open: Props["open"] }) {
  const [collapsed, setCollapsed] = useState(false);
  const { name, style, Icon } = connection(members[0]);
  return (
    <li className={"nm-item nm-branch nm-" + style}>
      <button
        type="button"
        className="nm-group"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
      >
        <Icon size={17} />
        {name}
        <b>{members.length}</b>
        {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </button>
      {!collapsed && (
        <ul className="nm-tree nm-leaves">
          {members.map((client) => (
            <ClientNode key={client.mac} client={client} local={!!pc && pc === client.ip} open={open} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function NetworkMap({ devices, router, live, open }: Props) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase("da-DK");
  const online = devices.filter((client) => client.online);
  const matches = online.filter((client) =>
    [client.alias, client.name, client.vendor, client.ip, client.mac, connection(client).name]
      .join(" ")
      .toLocaleLowerCase("da-DK")
      .includes(q),
  );
  const branches = new Map<string, Client[]>();
  for (const client of matches) {
    const key = connection(client).name;
    if (!branches.has(key)) branches.set(key, []);
    branches.get(key)!.push(client);
  }
  const wan = live && router?.wan?.toLowerCase();
  const status = wan === "connected" ? "Online" : wan === "disconnected" ? "Afbrudt" : "Ukendt";
  return (
    <section className="nm-map" aria-label="Netværkskort">
      <header className="nm-head">
        <div>
          <h3>Netværkskort</h3>
          <p aria-live="polite">
            {live ? "Forbundet" : "Senest registreret"} · {q && matches.length + " af "}
            {online.length} {online.length === 1 ? "enhed" : "enheder"}
          </p>
        </div>
        <div className="nt-filters">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Søg på netværkskortet"
              placeholder="Enhed, IP, producent"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
      </header>
      <div className="nm-canvas">
        <div className="nm-core">
          <div className="nm-wan">
            <Globe size={24} />
            <strong>Internet</strong>
            <small className={status === "Online" ? "good" : status === "Afbrudt" ? "bad" : "muted"}>
              {status}
            </small>
          </div>
          <div className="nm-router">
            <img src="/network-router.svg" alt="" />
            <strong>{router?.name || "Router"}</strong>
            <small>{[router?.model, router?.gw].filter(Boolean).join(" · ") || "Afventer routerdata"}</small>
          </div>
        </div>
        {branches.size ? (
          <ul className="nm-tree nm-links">
            {[...branches]
              .sort(([a], [b]) => a.localeCompare(b, "da", { numeric: true }))
              .map(([key, members]) => (
                <Branch key={key + Boolean(q)} members={members} pc={router?.pc} open={open} />
              ))}
          </ul>
        ) : (
          <p className="nm-empty">
            {q ? "Ingen enheder passer til søgningen." : "Ingen registrerede forbindelser."}
          </p>
        )}
      </div>
      <p className="nm-foot">
        {live ? "Routerens logiske forbindelser." : "Viser senest kendte forbindelser fra routeren."} Vælg en
        enhed for detaljer, eller fold en gruppe sammen.
      </p>
    </section>
  );
}
