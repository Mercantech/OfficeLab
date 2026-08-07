import { Navigate, Route, Routes } from "react-router-dom";
import OverviewPage from "./pages/OverviewPage";
import ServerPage from "./pages/ServerPage";

export default function App() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/">
          OfficeLab
        </a>
        <p className="tagline">Cluster monitor</p>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/servers/:id" element={<ServerPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
