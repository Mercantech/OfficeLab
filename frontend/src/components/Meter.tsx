type MeterProps = {
  label: string;
  value: number;
};

export default function Meter({ label, value }: MeterProps) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone = clamped >= 90 ? "hot" : clamped >= 75 ? "warm" : "ok";
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="mono">{clamped.toFixed(0)}%</span>
      </div>
      <div className="meter-track" aria-hidden>
        <div className={`meter-fill tone-${tone}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}
