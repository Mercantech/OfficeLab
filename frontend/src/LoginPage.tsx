import { ArrowRight, KeyRound, LoaderCircle, LockKeyhole } from "lucide-react";
import { ThemeToggle, Wordmark } from "./components/Controls";

function ServerIllustration() {
  return (
    <svg className="rack" viewBox="0 0 680 640" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="top" x1="0%" y1="0%" x2="95%" y2="60%">
          <stop stopColor="#f9fcff" />
          <stop offset="1" stopColor="#b6ceff" />
        </linearGradient>
        <linearGradient id="face" x1="0%" x2="90%" y2="40%">
          <stop stopColor="#a5bbff" />
          <stop offset="1" stopColor="#6883f4" />
        </linearGradient>
        <linearGradient id="side">
          <stop stopColor="#344ace" />
          <stop offset="1" stopColor="#243698" />
        </linearGradient>
        <pattern id="grid" width="104" height="56" patternUnits="userSpaceOnUse">
          <path d="M0 0 104 56M104 0 0 56" stroke="white" opacity=".16" strokeWidth=".8" />
          <circle cx="52" cy="28" r="1.7" fill="#ecf1ff" opacity=".6" />
        </pattern>
        <filter id="glow">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <filter id="shade" x="-60%" width="220%" y="-70%" height="250%">
          <feGaussianBlur stdDeviation="19" />
        </filter>
      </defs>
      <rect width="680" height="640" fill="url(#grid)" />
      <g stroke="#dae1ff" strokeWidth="1.5" strokeLinejoin="round">
        <path d="m-20 100 124 68 52-28 312 168 104-56 130 70M0 448l156-84 260 140 104-56 164 88M-10 340l114 60v48l117 63M404 398l116-62 52 28 113-61" />
        <path
          d="M-20 270 52 308 312 168 520 280 690 188M156 650l208-112 52 28 312-168"
          strokeDasharray="5 6"
        />
      </g>
      {[
        [104, 168],
        [156, 140],
        [520, 448],
        [104, 400],
        [572, 252],
        [572, 364],
        [156, 364],
        [416, 566],
      ].map(([x, y]) => (
        <g key={x + ":" + y}>
          <circle cx={x} cy={y} r="9" fill="#9bb6ff" opacity=".44" />
          <circle cx={x} cy={y} r="4" fill="white" />
        </g>
      ))}
      <path d="m140 412 198-109 202 109-202 114Z" fill="#111e7a" opacity=".8" filter="url(#shade)" />
      {[2, 1, 0].map((level) => (
        <g key={level} transform={`translate(340 ${100 + level * 81})`}>
          <path d="m-176 128 176 95 176-95v35L0 259l-176-96z" fill="#172971" />
          <path d="m-182 96 182 96v61l-172-91q-10-5-10-16z" fill="url(#face)" />
          <path d="m182 96-182 96v61l172-91q10-5 10-16z" fill="url(#side)" />
          <path
            d="M-180 94 -8 2q8-4 16 0l172 92q5 3 0 6L8 192q-8 4-16 0l-172-92q-5-3 0-6Z"
            fill="url(#top)"
            stroke="white"
            strokeWidth="1.6"
          />
          <g transform="matrix(1 .533 0 1 -166 123)">
            <rect width="151" height="29" rx="5" fill="#263987" />
            <circle cx="14" cy="14" r="6" fill="#75ffdd" filter="url(#glow)" />
            <circle cx="14" cy="14" r="3.8" fill="#81ffe2" />
            <circle cx="26" cy="14" r="3.2" fill="#a3bfef" />
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={`M${65 + i * 6} 9v11`}
                stroke="#98b9ff"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            ))}
          </g>
          <g transform="matrix(1 -.533 0 1 32 197)">
            {Array.from({ length: 19 }, (_, i) => (
              <path key={i} d={`M${i * 6} 0v22`} stroke="#152983" strokeWidth="2.8" strokeLinecap="round" />
            ))}
          </g>
          {!level && (
            <g transform="translate(0 90)">
              <path d="m-48 0 48-26L48 0 0 26Z" fill="#4a61e9" />
              <path d="M-45 12 0 36 45 12" stroke="#4a61e9" strokeWidth="6" strokeLinejoin="round" />
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}

type LoginProps = { onLogin: () => void; error?: string; loading?: boolean; onLogout?: () => void };
export default function LoginPage({ onLogin, error, loading, onLogout }: LoginProps) {
  return (
    <main className="login">
      <section className="login-main">
        <div className="split">
          <Wordmark />
          <ThemeToggle />
        </div>
        <div className="login-body">
          <div className="login-key">
            <KeyRound size={23} />
          </div>
          <h1>Log ind på OfficeLab</h1>
          <p>Brug din Mercantec-konto for at se serverstatus, ressourceforbrug og alarmer.</p>
          {error && (
            <div role="alert" className="login-error">
              {error}
            </div>
          )}
          <button className="signin" onClick={onLogin} disabled={loading}>
            {loading ? (
              <>
                Tjekker adgang <LoaderCircle className="spin" />
              </>
            ) : (
              <>
                Log ind med Mercantec Auth <ArrowRight />
              </>
            )}
          </button>
          {onLogout && (
            <button className="quiet" onClick={onLogout}>
              Ryd lokal session
            </button>
          )}
        </div>
        <footer>
          <LockKeyhole size={15} />
          Kun for brugere med adgang
        </footer>
      </section>
      <aside className="login-art" aria-hidden="true">
        <ServerIllustration />
      </aside>
    </main>
  );
}
