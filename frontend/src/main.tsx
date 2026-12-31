import { lazy, Suspense, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import AuthGate from "./auth/AuthGate";
import "./index.css";

const App = lazy(() => import("./App"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthGate>
      <BrowserRouter>
        <Suspense fallback={<div className="loading">Henter OfficeLab…</div>}>
          <App />
        </Suspense>
      </BrowserRouter>
    </AuthGate>
  </StrictMode>,
);
