import { NavLink, Navigate, Route, Routes, useLocation, Link } from "react-router-dom";
import { Bell, ChartNoAxesCombined, LayoutGrid, LogOut, Monitor, Network, RadioTower } from "lucide-react";
import { ThemeToggle, Wordmark } from "./components/Controls";
import { logout } from "./auth/session";
import AlertsPage from "./pages/AlertsPage";
import ChecksPage from "./pages/ChecksPage";
import ComparePage from "./pages/ComparePage";
import OverviewPage from "./pages/OverviewPage";
import ServerPage from "./pages/ServerPage";
import NetworkPage from "./pages/NetworkPage";

const sections = [
  ["/", LayoutGrid, "Overblik"],
  ["/compare", ChartNoAxesCombined, "Sammenlign"],
  ["/checks", RadioTower, "Tjenester"],
  ["/network", Network, "Netværk"],
  ["/alerts", Bell, "Alarmer"],
] as const;

export default function App() {
  const { pathname } = useLocation();
  if (pathname === "/wall")
    return (
      <main>
        <OverviewPage wall />
      </main>
    );
  return (
    <>
      <a className="skip" href="#content">
        Gå til indhold
      </a>
      <header className="mast">
        <div className="shell">
          <Link to="/" aria-label="OfficeLab">
            <Wordmark />
          </Link>
          <nav aria-label="Hovedmenu">
            {sections.map(([path, Icon, label]) => (
              <NavLink
                key={path}
                to={path}
                end={path === "/"}
                className={({ isActive }) =>
                  isActive || (path === "/" && pathname.startsWith("/servers/")) ? "active" : ""
                }
              >
                <Icon />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="tools">
            <Link to="/wall" className="button" aria-label="Åbn storskærm" title="Storskærm">
              <Monitor />
              <span>Storskærm</span>
            </Link>
            <ThemeToggle />
            <button className="icon-btn" onClick={logout} title="Log ud" aria-label="Log ud">
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main className="shell main" id="content">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/servers/:id" element={<ServerPage />} />
          <Route path="/checks" element={<ChecksPage />} />
          <Route path="/network" element={<NetworkPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
