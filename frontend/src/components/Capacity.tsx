import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Cpu, HardDrive, Info, MemoryStick, X } from "lucide-react";
import { GiB, quantity, resources, type Summary } from "../utils/capacity";
import { serverLabel } from "../utils/format";
import { detailPath, lineColor } from "./ServerCard";
import "./capacity.css";

const labels = { cpu: "CPU", ram: "RAM", disk: "Systemdisk" };
const icons = { cpu: Cpu, ram: MemoryStick, disk: HardDrive };

type Props = {
  summary: Summary;
  dockerOnly: boolean;
  setDockerOnly: (on: boolean) => void;
  planning: boolean;
  close: () => void;
  stale: boolean;
};

export default function Capacity({ summary, dockerOnly, setDockerOnly, planning, close, stale }: Props) {
  const [info, setInfo] = useState(false);
  const online = summary.rows.filter(row => row.server.online).length;
  return (
    <section className="capacity panel" aria-label="Samlet ledig kapacitet">
      <div className="capacity-main">
        <div className="capacity-scope">
          <h2>
            {stale ? "Sidste måling" : "Samlet ledigt"}
            <button type="button" aria-label="Om kapacitet" aria-expanded={info} onClick={() => setInfo(!info)}>
              <Info size={15} />
            </button>
          </h2>
          <div className="segmented" role="group" aria-label="Vis maskiner">
            <button aria-pressed={!dockerOnly} onClick={() => setDockerOnly(false)}>Alle</button>
            <button aria-pressed={dockerOnly} onClick={() => setDockerOnly(true)}>Kun Docker</button>
          </div>
        </div>
        {resources.map(key => {
          const Icon = icons[key];
          const { free, total, count, best, max } = summary[key];
          return (
            <div className="capacity-metric" data-resource={key} key={key}>
              <div className="capacity-label">
                <Icon size={16} /> {labels[key]}
                {count < online ? <span className="warn">{count} af {online} målt</span> :
                  best && !stale && (
                    <Link to={detailPath(best)} title={quantity(key, max, true) + " ledigt"}>
                      Mest på <i style={{ background: lineColor(best.id) }} />{serverLabel(best)}
                    </Link>
                  )}
              </div>
              <div className="capacity-value">
                <strong>{count ? quantity(key, free, true) : "—"}</strong>
                {!!count && <span>af {quantity(key, total)}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {info && (
        <p className="capacity-info">
          Kun online maskiner med målinger tæller med. I visningen Ledigt sammenlignes hver ressource
          på tværs af kortene. Den længste bjælke viser mest ledig kapacitet.
          Disk omfatter systemdisken uden reserveret plads. CPU er et øjebliksskøn i logiske tråde.
          Tråde på forskellige processorer kan have forskellig ydelse.
        </p>
      )}
      {planning && <Placement summary={summary} stale={stale} close={close} />}
    </section>
  );
}

function Placement({ summary, stale, close }: Pick<Props, "summary" | "stale" | "close">) {
  const [disk, setDisk] = useState("");
  const [ram, setRam] = useState("");
  const valid = [disk, ram].every(n => !n || /^\d+(?:[.,]\d+)?$/.test(n));
  const diskBytes = Number(disk.replace(",", ".")) * GiB;
  const ramBytes = Number(ram.replace(",", ".")) * GiB;
  const hosts = summary.rows.filter(({ server, capacity: c }) =>
    server.online && (!diskBytes || (c.disk && c.disk.free >= diskBytes)) &&
    (!ramBytes || (c.ram && c.ram.free >= ramBytes))
  );
  return (
    <div className="placement">
      <div className="placement-fields">
        <label>Disk (GiB)
          <input inputMode="decimal" placeholder="0" maxLength={10} value={disk}
            onChange={event => setDisk(event.target.value)} />
        </label>
        <label>RAM (GiB)
          <input inputMode="decimal" placeholder="0" maxLength={10} value={ram}
            onChange={event => setRam(event.target.value)} />
        </label>
      </div>
      <div className="placement-result" role="status">
        {stale ? "Afventer nye målinger." :
          !valid ? "Angiv positive tal i GiB." :
          !diskBytes && !ramBytes ? "Angiv, hvor meget plads opgaven kræver på én maskine." :
          !hosts.length ? "Ingen målinger viser tilstrækkelig plads på én maskine." :
          <>
            <span>Plads lige nu</span>
            {hosts.map(({ server }) => (
              <Link key={server.id} to={detailPath(server)}>
                <CheckCircle2 size={15} />{serverLabel(server)}
              </Link>
            ))}
          </>}
      </div>
      <button className="icon-btn" onClick={close} aria-label="Luk pladstjek"><X /></button>
    </div>
  );
}
