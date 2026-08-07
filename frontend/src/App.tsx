import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import AlertsPage from "./pages/AlertsPage";
import ChecksPage from "./pages/ChecksPage";
import ComparePage from "./pages/ComparePage";
import OverviewPage from "./pages/OverviewPage";
import ServerPage from "./pages/ServerPage";

export default function App() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <a className="brand" href="/">
            OfficeLab
          </a>
          <p className="tagline">Cluster monitor</p>
        </div>
        <nav className="nav">
          <NavLink to="/" end>
            Servere
          </NavLink>
          <NavLink to="/checks">Checks</NavLink>
          <NavLink to="/alerts">Alerts</NavLink>
          <NavLink to="/compare">Sammenlign</NavLink>
        </nav>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/servers/:id" element={<ServerPage />} />
          <Route path="/checks" element={<ChecksPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
