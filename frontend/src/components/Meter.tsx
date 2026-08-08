type Props = {
  label: string;
  value: number;
  detail?: string;
  large?: boolean;
};

export default function Meter({ label, value, detail, large }: Props) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone = clamped >= 90 ? "hot" : clamped >= 75 ? "warm" : "ok";
  return (
    <div className={`meter ${large ? "meter-lg" : ""}`}>
      <div className="meter-head">
        <span>{label}</span>
        <span className={`mono meter-value tone-text-${tone}`}>{clamped.toFixed(0)}%</span>
      </div>
      <div className="meter-track" aria-hidden>
        <div className={`meter-fill tone-${tone}`} style={{ width: `${clamped}%` }} />
      </div>
      {detail && <p className="meter-detail mono">{detail}</p>}
    </div>
  );
}
