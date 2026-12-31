import { useState } from "react";
import { BellRing, Check, CirclePause, Gauge, Play, ShieldCheck, X } from "lucide-react";
import { authenticatedFetch } from "../auth/session";
import "./networkActions.css";

type Kind = "pause" | "priority";
type Policy = { enabled: boolean; managed: string[]; external: string[]; t: number };
export type Rules = Record<Kind, Policy | null>;
export type DiscordStatus = { enabled: boolean; last: number | null; failed: number | null };
type Preview = {
  kind: Kind;
  mac: string;
  enable: boolean;
  token: string;
  globalBefore: boolean;
  globalAfter: boolean;
};
type Props = {
  mac: string;
  name: string;
  own: boolean;
  online: boolean;
  guest: boolean;
  live: boolean;
  canEdit: boolean;
  rules?: Rules;
  refresh: () => void;
};

async function send<T>(body: object): Promise<T> {
  const response = await authenticatedFetch("/api/network/manage", body).catch(() => {
    throw new Error("Forbindelsen blev afbrudt. Kontrollér status, før du prøver igen.");
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw new Error(
      typeof result?.detail === "string"
        ? result.detail
        : "Handlingen kunne ikke bekræftes. Kontrollér status.",
    );
  return result;
}
const names = { priority: "Båndbreddeprioritering", pause: "Internetpause" };
const toggles = {
  priority: ["Fjern prioritering", "Giv høj prioritet"],
  pause: ["Genoptag internet", "Sæt internet på pause"],
};
const verbs = (k: Kind, on: boolean) => toggles[k][on ? 1 : 0];
const time = (t: number) =>
  new Date(t * 1000).toLocaleString("da-DK", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export function Actions({ mac, name, own, online, guest, live, canEdit, rules, refresh }: Props) {
  const [preview, setPreview] = useState<Preview>();
  const [busy, working] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function plan(kind: Kind, enable: boolean) {
    if (busy) return;
    working(true);
    setError("");
    setMessage("");
    try {
      setPreview(await send<Preview>({ action: "policy_preview", kind, enable, mac }));
    } catch (e) {
      setError((e as Error).message);
      refresh();
    } finally {
      working(false);
    }
  }
  async function apply() {
    if (!preview || busy) return;
    working(true);
    setError("");
    try {
      await send({ action: "policy_apply", token: preview.token, confirm: true });
      setMessage(
        names[preview.kind] +
          (preview.enable ? " er aktiveret." : " er fjernet.") +
          " Indstillingen er kontrolleret på routeren.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      working(false);
      setPreview(undefined);
      refresh();
    }
  }
  return (
    <>
      {error && (
        <p className="na-notice bad" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="na-notice good" role="status">
          <Check size={16} />
          {message}
        </p>
      )}
      {preview ? (
        <section className="nx-box">
          <h3>{verbs(preview.kind, preview.enable)}?</h3>
          <div className="nx-confirm">
            <b>{name}</b>
            <span>{mac}</span>
            {preview.globalBefore !== preview.globalAfter && (
              <p>
                Funktionen {preview.kind === "priority" ? "QoS" : "forældrekontrol"} bliver samtidig slået{" "}
                {preview.globalAfter ? "til" : "fra"} på routeren.
              </p>
            )}
            {preview.enable && preview.kind === "pause" && (
              <p className="warn">
                Enheden mister internetadgangen, indtil du genoptager den her. Undgå at sætte den enhed på
                pause, du bruger til OfficeLab. Hav en anden forbindelse klar.
              </p>
            )}
            {preview.enable && preview.kind === "priority" && (
              <p>Høj prioritet kan give andre enheder mindre kapacitet, når forbindelsen er belastet.</p>
            )}
            <p>Kontrollér enheden og bekræft inden 90 sekunder. Undgå samtidige ændringer i Linksys.</p>
            <div className="nx-flex">
              <button className="button" onClick={() => setPreview(undefined)} disabled={busy}>
                Annuller
              </button>
              <button
                className={
                  "button " + (preview.kind === "pause" && preview.enable ? "nx-danger" : "nx-primary")
                }
                onClick={apply}
                disabled={!live || !canEdit || busy}
              >
                {busy ? "Kontrollerer…" : "Bekræft ændring"}
              </button>
            </div>
          </div>
        </section>
      ) : (
        (["priority", "pause"] as Kind[]).map((k) => {
          const pause = k === "pause",
            rule = rules?.[k];
          const managed = !!rule?.managed.includes(mac),
            external = !!rule?.external.includes(mac);
          const unavailable = !live || !rule || Math.abs(Date.now() / 1000 - rule.t) > 90;
          const explanation = !canEdit
            ? "Kun operatører kan ændre regler."
            : unavailable
              ? "Afventer aktuelle data fra routeren."
              : external
                ? "Denne regel administreres i Linksys."
                : own && pause
                  ? "Måle-pc’en er beskyttet mod internetpause."
                  : !managed && (!online || guest)
                    ? "Vælg en aktiv enhed på det primære netværk."
                    : "";
          const Icon = pause ? (managed ? Play : CirclePause) : Gauge;
          return (
            <section className="nx-box" key={k}>
              <div className="nx-row">
                <h3>{names[k]}</h3>
                <span
                  className={
                    "pill " +
                    (unavailable ? "muted" : managed && rule?.enabled ? (pause ? "warn" : "good") : "muted")
                  }
                >
                  <i />
                  {unavailable
                    ? "Ukendt"
                    : external
                      ? "Linksys-regel"
                      : managed
                        ? rule?.enabled
                          ? pause
                            ? "På pause"
                            : "Høj prioritet"
                          : "Inaktiv regel"
                        : pause
                          ? "Ingen pause"
                          : "Normal"}
                </span>
              </div>
              <p>
                {pause
                  ? "Luk for internetadgang for denne MAC-adresse, indtil du selv genoptager den. Enheden kan stadig være tilsluttet lokalnettet."
                  : "Giv enheden højere prioritet ved belastning. Du ændrer hverken abonnementet eller en fast hastighedsgrænse."}
              </p>
              {explanation ? (
                <p className="warn">{explanation}</p>
              ) : (
                <div>
                  <button
                    className={"button " + (pause && !managed ? "nx-danger" : "nx-primary")}
                    disabled={busy}
                    onClick={() => plan(k, !managed)}
                  >
                    <Icon />
                    {verbs(k, !managed)}
                  </button>
                </div>
              )}
            </section>
          );
        })
      )}
    </>
  );
}

export function Alerts({
  discord,
  canEdit,
  refresh,
}: {
  discord?: DiscordStatus;
  canEdit: boolean;
  refresh: () => void;
}) {
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [error, fail] = useState("");
  async function change(on: boolean) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await send(on ? { action: "discord_on", url: url.trim() } : { action: "discord_off" });
      setUrl("");
      edit(false);
      refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="na-discord">
      <div className="nx-row">
        <div className="nx-flex">
          <BellRing size={18} />
          <h3>Discord-advarsler</h3>
          <span className={"pill " + (discord?.failed ? "warn" : discord?.enabled ? "good" : "muted")}>
            <i />
            {!discord
              ? "Afventer"
              : discord.failed
                ? "Levering fejlede"
                : discord.enabled
                  ? "Aktiv"
                  : "Ikke tilsluttet"}
          </span>
        </div>
        {canEdit && !editing && (
          <button className="button" onClick={() => edit(true)}>
            {discord?.enabled ? "Administrer" : "Forbind Discord"}
          </button>
        )}
      </div>
      <p>
        Når en enhed, der ikke er markeret som kendt, tilslutter sig, sendes antallet og et link til
        OfficeLab. Højst én advarsel pr. enhed i døgnet.
      </p>
      {discord?.last && <p>Senest sendt {time(discord.last)}</p>}
      {discord?.failed && (
        <p className="warn">Levering fejlede {time(discord.failed)}. Kontrollér webhooken.</p>
      )}
      {canEdit && editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change(true);
          }}
        >
          <label>
            Discord-webhook til en privat tekstkanal
            <input
              type="password"
              autoComplete="off"
              placeholder="https://discord.com/api/webhooks/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={300}
              disabled={busy}
              required
            />
          </label>
          <p>
            Opret en webhook under kanalens integrationer. OfficeLab kontrollerer den hos Discord og gemmer
            den krypteret på måle-pc’en. Der sendes ingen enhedsnavne, IP- eller MAC-adresser.
          </p>
          <div className="nx-flex">
            <button className="button" disabled={busy || !url.trim()}>
              <ShieldCheck />
              {busy ? "Vent…" : "Kontrollér og aktivér"}
            </button>
            {discord?.enabled && (
              <button type="button" className="button bad" disabled={busy} onClick={() => change(false)}>
                Fjern webhook
              </button>
            )}
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() => {
                edit(false);
                setUrl("");
                fail("");
              }}
            >
              <X />
              Annuller
            </button>
          </div>
          {error && (
            <p role="alert" className="bad">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
