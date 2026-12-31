import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, CheckCircle, Copy, ExternalLink, RotateCw, Search, Terminal, X } from "lucide-react";
import { operate, type ContainerInfo, type ServerSummary } from "../api/client";
import { serverLabel } from "../utils/format";
import { time } from "./Controls";

function Dialog({ title, children, close, locked, wide }: {
  title: string; children: ReactNode; close: () => void; locked?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={"ops-dialog" + (wide ? " ops-wide" : "")}
      ref={ref} aria-labelledby="ops-title"
      onCancel={event => {
        event.preventDefault();
        if (!locked) close();
      }}
    >
      <div className="ops-bar">
        <h2 id="ops-title">{title}</h2>
        <button className="icon-btn" aria-label="Luk" onClick={close} disabled={locked}><X /></button>
      </div>
      {children}
    </dialog>
  );
}

function CopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    setStatus("");
  }, [text]);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 3000);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Kopieret");
    } catch {
      setStatus("Kopiér manuelt");
    }
  }
  return (
    <button className="button" aria-live="polite" onClick={copy} disabled={!text}>
      {status === "Kopieret" ? <Check /> : <Copy />}{status || "Kopiér"}
    </button>
  );
}

const launchers = new Map([
  ["mainhost", "officelab-ssh://connect/mainhost"],
  ["mags-laptop", "officelab-ssh://connect/mags-laptop"],
  ["bigmachine", "officelab-ssh://connect/bigmachine"],
  ["mags-pc", "officelab-ssh://connect/mags-pc"],
]);

export function terminalFor(server: ServerSummary) {
  const launcher = launchers.get(server.id);
  const target = server.ssh_target;
  if (!launcher || !target || !/^(?:[a-z0-9_][a-z0-9_.-]*@)?[a-z0-9][a-z0-9_.-]*$/i.test(target)) return null;
  return { launcher, command: "ssh " + target };
}

export function TerminalDialog({ server, close }: { server: ServerSummary; close: () => void }) {
  const terminal = terminalFor(server);
  if (!terminal) return null;
  return (
    <Dialog title={"SSH-terminal · " + serverLabel(server)} close={close}>
      <div className="ops-command">
        <Terminal size={18} />
        <code>{terminal.command}</code>
        <CopyButton text={terminal.command} />
      </div>
      <p className="muted">
        Kør kommandoen i din egen terminal, eller åbn forbindelsen med OfficeLab SSH på denne pc.
        {server.id !== "mainhost" && " Brug Twingate uden for det lokale netværk."}
      </p>
      <div className="ops-actions">
        <a className="button ops-primary" href={terminal.launcher}>
          <ExternalLink /> Åbn i Windows
        </a>
      </div>
    </Dialog>
  );
}

export type Selection = { server: ServerSummary; item: ContainerInfo; action: "logs" | "restart" };

export function unavailable(server: ServerSummary, item: ContainerInfo, stale: boolean, action: Selection["action"]) {
  if (stale) return "Status kunne ikke opdateres.";
  if (!server.online) return "Maskinen er offline.";
  if (!server.operations_online) return "Styring er ikke tilgængelig på denne maskine.";
  if (action === "logs") return item.can_logs ? "" : "Logadgang er ikke tilladt.";
  if (item.state !== "running") return "Tjenesten kører ikke.";
  return item.can_restart ? "" : "Tjenesten er beskyttet mod genstart.";
}

export function OperationDialog({ selection, servers, stale, refresh, close }: {
  selection: Selection; servers: ServerSummary[]; stale: boolean; refresh: () => void; close: () => void;
}) {
  const { server, item, action } = selection;
  const current = servers.find(s => s.id === server.id);
  const target = current?.containers.find(c => c.id === item.id && c.name === item.name);
  const reason = current && target ? unavailable(current, target, stale, action)
    : "Tjenesten har ændret sig. Vælg den igen.";
  const logs = action === "logs";
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<50 | 100 | 200>(100);
  const [filter, setFilter] = useState("");
  const [result, setResult] = useState<{ output: string; at: Date }>();
  const [error, setError] = useState("");
  const started = useRef(false);

  async function request(count = lines) {
    if (busy || reason) return;
    setBusy(true);
    setError("");
    try {
      const output = await operate(server.id, item,
        logs ? { action: "logs", lines: count } : { action: "restart", confirm: true });
      setResult({ output, at: new Date() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (!logs) refresh();
    }
  }
  useEffect(() => {
    // StrictMode replays mount effects. Load once, then only on explicit requests.
    if (!logs || started.current) return;
    started.current = true;
    void request();
  }, []);
  const text = result?.output ?? "";
  const visible = filter ? text.split("\n").filter(line =>
    line.toLowerCase().includes(filter.toLowerCase())).join("\n") : text;
  return (
    <Dialog title={logs ? "Logs" : "Genstart tjeneste"} close={close} locked={busy && !logs} wide={logs}>
      <div className="ops-context">
        <strong>{item.name}</strong>
        <small>{serverLabel(server)} · {item.id}</small>
      </div>
      {error && <p className="bad" role="alert">{error}</p>}
      {reason && !error && !busy && (logs || !result) && <p className="warn" role="status">{reason}</p>}
      {logs ? (
        <>
          <div className="ops-tools">
            <label className="ops-search">
              <Search size={16} />
              <input type="search" aria-label="Filtrér loglinjer" placeholder="Filtrér loglinjer…"
                value={filter} onChange={event => setFilter(event.target.value)} />
            </label>
            <select aria-label="Antal linjer" value={lines} disabled={busy || !!reason}
              onChange={event => {
                const count = Number(event.target.value) as typeof lines;
                setLines(count);
                void request(count);
              }}>
              {[50, 100, 200].map(n => <option value={n} key={n}>{n} linjer</option>)}
            </select>
            <button className="button" onClick={() => request()} disabled={busy || !!reason}>
              <RotateCw className={busy ? "spin" : ""} />Opdater
            </button>
          </div>
          <pre className="ops-output" tabIndex={0} aria-label="Logindhold" aria-busy={busy}>
            {visible || (busy ? "Henter logs…" : !result ? "Ingen log hentet." :
              text ? "Ingen linjer matcher." : "Loggen er tom.")}
          </pre>
          <div className="ops-bar">
            <small className="muted" role="status">
              {busy ? "Henter logs…" : result && "Hentet " + time(result.at)}
            </small>
            <CopyButton text={visible} />
          </div>
        </>
      ) : result ? (
        <>
          <p className="good ops-state" role="status"><CheckCircle size={16} /> Tjenesten er genstartet.</p>
          <div className="ops-actions"><button className="button" onClick={close}>Luk</button></div>
        </>
      ) : (
        <>
          {!error && <p>Genstart kan kortvarigt afbryde tjenesten på <strong>{serverLabel(server)}</strong>.</p>}
          <div className="ops-actions">
            <button className="button" onClick={close} disabled={busy}>{error ? "Luk" : "Annuller"}</button>
            {!error && <button className="button ops-confirm" onClick={() => request()} disabled={busy || !!reason}>
              <RotateCw className={busy ? "spin" : ""} />{busy ? "Genstarter…" : "Bekræft genstart"}
            </button>}
          </div>
        </>
      )}
    </Dialog>
  );
}
