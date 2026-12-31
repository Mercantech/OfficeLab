import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Clock3, Download, Gauge, LoaderCircle } from "lucide-react";
import { authenticatedFetch } from "../auth/session";
import { usePolling } from "../usePolling";
import "./networkHealth.css";

type Value = number | null;
type Test = { t: number; source: "auto" | "manual"; down: Value; up: Value; error: string | null };
type Day = { day: string; n: number; lost: number; mean: Value; p95: Value; jitter: Value; coverage: Value };
type Report = { enabled: boolean; running: boolean; next: Value; retry: number; tests: Test[]; days: Day[] };
type Action = "test" | "auto_on" | "auto_off";

const clock = new Intl.DateTimeFormat("da-DK", {
  timeZone: "Europe/Copenhagen",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const date = new Intl.DateTimeFormat("da-DK", {
  timeZone: "Europe/Copenhagen",
  month: "short",
  day: "numeric",
  weekday: "short",
});
const stamp = (seconds: number) => clock.format(seconds * 1000);
const format = (n: Value, digits = 2, unit = "") =>
  n == null ? "–" : n.toLocaleString("da-DK", { maximumFractionDigits: digits }) + unit;
const source = (test: Test) => (test.source === "auto" ? "Automatisk" : "Manuel");
const outcome = (test: Test) => (!test.error ? "OK" : test.down == null ? "Mislykket" : "Delvis");
const loss = (day: Day) => (day.n ? (day.lost * 100) / day.n : null);

async function load(): Promise<Report> {
  const response = await authenticatedFetch("/api/network/health");
  if (!response.ok) throw new Error();
  return response.json();
}

function saveCSV(name: string, header: string, rows: (string | Value)[][]) {
  const text = [
    header,
    ...rows.map((row) =>
      row
        .map((item) => (typeof item === "number" ? item.toString().replace(".", ",") : (item ?? "")))
        .join(";"),
    ),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "officelab-" + name + "-" + new Date().toISOString().slice(0, 10) + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SpeedHistory({ tests }: { tests: Test[] }) {
  const [all, expand] = useState(false);
  const max = tests.reduce((m, test) => Math.max(m, test.down ?? 0, test.up ?? 0), 1);
  function csv() {
    saveCSV(
      "hastighed",
      "Tid (UTC);Start;Download (Mbit/s);Upload (Mbit/s);Status",
      tests.map((t) => [new Date(t.t * 1000).toISOString(), source(t), t.down, t.up, outcome(t)]),
    );
  }
  return (
    <section className="nh-history">
      <div className="nh-between">
        <h3>Seneste test</h3>
        <button className="button" disabled={!tests.length} onClick={csv}>
          <Download /> Hent test som CSV
        </button>
      </div>
      {tests.length ? (
        <>
          <div className="nh-key">
            <span>
              <i className="nh-down" />
              Download
            </span>
            <span>
              <i className="nh-up" />
              Upload
            </span>
            <span>Mbit/s</span>
          </div>
          <ol className="nh-runs" aria-label="Hastighedstest fra de seneste 30 dage">
            {tests.slice(0, all ? undefined : 5).map((t) => (
              <li key={t.t}>
                <span>
                  <time dateTime={new Date(t.t * 1000).toISOString()}>{stamp(t.t)}</time>
                  <small>
                    {source(t)}
                    {t.error && <strong className="warn"> · {outcome(t)}</strong>}
                  </small>
                </span>
                <span className="nh-bars" aria-hidden="true">
                  <i className="nh-down" style={{ width: ((t.down ?? 0) * 100) / max + "%" }} />
                  <i className="nh-up" style={{ width: ((t.up ?? 0) * 100) / max + "%" }} />
                </span>
                <span className="nh-rates">
                  <span>
                    <ArrowDown color="var(--sea)" aria-label="Download" />
                    {format(t.down, 1)}
                  </span>
                  <span>
                    <ArrowUp color="var(--purple)" aria-label="Upload" />
                    {format(t.up, 1)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          {tests.length > 5 && (
            <button type="button" className="quiet" aria-expanded={all} onClick={() => expand(!all)}>
              {all ? "Vis de seneste fem" : "Vis alle " + tests.length + " test"}
            </button>
          )}
        </>
      ) : (
        <p>Her vises de sidste 30 dages målinger, når den første test er afsluttet.</p>
      )}
    </section>
  );
}

function Stability({ days }: { days: Day[] }) {
  function csv() {
    saveCSV(
      "stabilitet",
      "Dato (dansk tid);Pingforsøg;Uden svar;Tab (%);Gennemsnit (ms);P95 (ms);Jitter (ms);Dækning (%)",
      days.map((d) => [
        new Date(d.day + "T12:00:00Z").toISOString().slice(0, 10),
        d.n,
        d.lost,
        loss(d),
        d.mean,
        d.p95,
        d.jitter,
        d.coverage,
      ]),
    );
  }
  return (
    <section className="nh-stability">
      <div className="nh-between">
        <div>
          <h3>Stabilitet de seneste syv dage</h3>
          <p>Ping fra måle-pc’en til 1.1.1.1 · Dansk tid</p>
        </div>
        <button className="button" onClick={csv} disabled={!days.some((day) => day.n)}>
          <Download /> Hent rapport som CSV
        </button>
      </div>
      <table className="nh-report" aria-label="Daglig forbindelsesrapport">
        <thead>
          <tr>
            {["Dag", "Pingforsøg", "Uden svar", "Andel", "Gennemsnit", "P95", "Jitter", "Dækning"].map(
              (label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{date.format(new Date(d.day + "T12:00:00Z"))}</th>
              {d.n > 0 ? (
                <>
                  <td data-label="Pingforsøg">{format(d.n)}</td>
                  <td data-label="Uden svar">{format(d.lost)}</td>
                  <td data-label="Andel uden svar" className={d.lost ? "warn" : "good"}>
                    {format(loss(d), 3, " %")}
                  </td>
                  <td data-label="Gennemsnit">{format(d.mean, 2, " ms")}</td>
                  <td data-label="P95">{format(d.p95, 2, " ms")}</td>
                  <td data-label="Jitter">{format(d.jitter, 2, " ms")}</td>
                  <td data-label="Dækning">
                    <span className="nh-coverage">
                      {d.coverage != null && (
                        <meter aria-label="Måledækning" min={0} max={100} value={d.coverage} />
                      )}
                      {format(d.coverage, 1, " %")}
                    </span>
                  </td>
                </>
              ) : (
                <td className="nh-missing" colSpan={7}>
                  Ingen målinger
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        P95 er den svartid, som 95 % af svarene ligger under eller på. Jitter er den gennemsnitlige forskel i
        svartid mellem to på hinanden følgende svar. Dækningen viser andelen af forventede målinger frem til
        nu. Et manglende svar fra ét mål kan også skyldes filtrering.
      </p>
    </section>
  );
}

export default function NetworkHealth({ canEdit }: { canEdit: boolean }) {
  const { data, error, refresh } = usePolling(load, 15000);
  const [pending, setPending] = useState<Action>();
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!data?.running) return;
    const timer = window.setInterval(refresh, 3000);
    return () => window.clearInterval(timer);
  }, [data?.running, refresh]);

  async function submit(action: Action) {
    if (!canEdit || pending || error) return;
    setPending(action);
    setProblem("");
    setNotice("");
    try {
      const response = await authenticatedFetch("/api/network/manage", { action });
      const reply = await response.json().catch(() => null);
      if (!response.ok || !reply?.ok) {
        setProblem(typeof reply?.detail === "string" ? reply.detail : "Handlingen blev ikke bekræftet.");
      } else if (action !== "test") {
        setNotice(action === "auto_on" ? "Daglig test er slået til." : "Daglig test er slået fra.");
      }
    } catch {
      setProblem("Måleren svarede ikke. Opdater siden for at se status.");
    } finally {
      setPending(undefined);
      refresh();
    }
  }

  const latest = data?.tests[0];
  const running = data?.running || pending === "test";
  const cooling = data && data.retry * 1000 > Date.now();
  return (
    <div className="nh">
      {error && (
        <p className="bad" role="alert">
          Rapporten kunne ikke opdateres.{" "}
          <button className="quiet" onClick={refresh}>
            Prøv igen
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Henter forbindelsesrapport…</p>}
      {data && (
        <>
          <div className="nh-summary">
            <section className="nh-run">
              <div className="nh-between">
                <h3>Hastighedstest</h3>
                {canEdit && (
                  <button
                    className="button nh-start"
                    disabled={!!pending || running || cooling || !!error}
                    onClick={() => submit("test")}
                  >
                    {running ? (
                      <>
                        <LoaderCircle className="spin" /> Tester…
                      </>
                    ) : (
                      <>
                        <Gauge /> Start test
                      </>
                    )}
                  </button>
                )}
              </div>
              <p role="status">
                {running
                  ? "Måling i gang. Resultatet vises her."
                  : latest
                    ? "Seneste forsøg · " + stamp(latest.t)
                    : "Ingen test endnu."}
              </p>
              <div className="nh-results">
                <div>
                  <span>
                    <ArrowDown color="var(--sea)" /> Download
                  </span>
                  <strong>{format(latest?.down ?? null, 1)}</strong> Mbit/s
                </div>
                <div>
                  <span>
                    <ArrowUp color="var(--purple)" /> Upload
                  </span>
                  <strong>{format(latest?.up ?? null, 1)}</strong> Mbit/s
                </div>
              </div>
              {latest?.error && !running && (
                <p className="warn">Seneste test kunne ikke gennemføres. {latest.error}</p>
              )}
              <p>
                Måle-pc’en overfører ca. 8 MB pr. test til og fra Cloudflare. Resultatet er et skøn for én
                HTTPS-forbindelse og kan påvirkes af anden trafik.
              </p>
              {canEdit && cooling && !running && <p>Næste manuelle test er mulig fra {stamp(data.retry)}.</p>}
              <div className="nh-auto">
                <div>
                  <strong>
                    <Clock3 size={15} /> Daglig test · 04.00
                  </strong>
                  <p>
                    {data.enabled && data.next
                      ? "Næste test " + stamp(data.next)
                      : data.enabled
                        ? "Aktiv"
                        : "Slået fra"}{" "}
                    · Dansk tid
                  </p>
                </div>
                {canEdit && (
                  <button
                    role="switch"
                    aria-label="Daglig hastighedstest"
                    aria-checked={data.enabled}
                    disabled={!!pending || !!error}
                    onClick={() => submit(data.enabled ? "auto_off" : "auto_on")}
                  >
                    <span />
                  </button>
                )}
              </div>
              {!canEdit && <p>Kun operatører kan starte test eller ændre tidsplanen.</p>}
              {notice && (
                <p className="good" role="status">
                  {notice}
                </p>
              )}
              {problem && (
                <p className="bad" role="alert">
                  {problem}
                </p>
              )}
            </section>
            <SpeedHistory tests={data.tests} />
          </div>
          <Stability days={data.days} />
        </>
      )}
    </div>
  );
}
