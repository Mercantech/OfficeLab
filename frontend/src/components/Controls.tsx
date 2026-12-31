import { AlertCircle, RefreshCw, Sun, Moon } from "lucide-react";
import { useState } from "react";
import type { ChartRange } from "../utils/charts";

const ranges: [ChartRange, string][] = [
  ["1h", "1 t"],
  ["6h", "6 t"],
  ["24h", "24 t"],
  ["7d", "7 d"],
  ["30d", "30 d"],
];

export function RangeSelect({ value, onChange }: { value: ChartRange; onChange: (v: ChartRange) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Periode">
      {ranges.map(([k, label]) => (
        <button type="button" key={k} aria-pressed={k === value} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Wordmark() {
  return (
    <span className="brand">
      <img width={34} height={34} src="/mark.svg" alt="" />
      OfficeLab
    </span>
  );
}

const isDark = () =>
  (localStorage.getItem("office.theme") ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
document.documentElement.dataset.theme = isDark() ? "dark" : "light";

export function ThemeToggle() {
  const [dark, setDark] = useState(isDark);
  const label = dark ? "Lyst tema" : "Mørkt tema";
  return (
    <button
      className="icon-btn"
      title={label}
      aria-label={label}
      onClick={() => {
        const theme = dark ? "light" : "dark";
        localStorage.setItem("office.theme", theme);
        document.documentElement.dataset.theme = theme;
        setDark(!dark);
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}

export const time = (date: Date) =>
  date.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const stamp = (date: string) =>
  new Date(date).toLocaleString("da-DK", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const decimal = (n: number) => n.toLocaleString("da-DK", { maximumFractionDigits: 1 });

type Poll = { updated: Date | null; error: string | null; pending: boolean; refresh: () => void };
export function Refresh({ poll }: { poll: Poll }) {
  return (
    <div className="refresh">
      <span className={poll.error ? "bad" : ""}>
        {poll.updated ? "Opdateret " + time(poll.updated) : "Afventer data"}
      </span>
      <button
        className="icon-btn"
        aria-label="Opdater nu"
        title="Opdater nu"
        disabled={poll.pending}
        onClick={poll.refresh}
      >
        <RefreshCw className={poll.pending ? "spin" : ""} />
      </button>
    </div>
  );
}

export function Notice({ poll }: { poll: Poll }) {
  if (poll.error)
    return (
      <div className="notice" role="alert">
        <AlertCircle />
        {poll.error}
        {poll.updated ? " · Viser seneste måling" : ""}
        <button className="button" onClick={poll.refresh}>
          Prøv igen
        </button>
      </div>
    );
  if (!poll.updated)
    return (
      <div className="loading" role="status">
        Henter målinger…
      </div>
    );
  return null;
}
