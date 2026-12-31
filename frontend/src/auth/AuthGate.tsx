import { useEffect, useState, type ReactNode } from "react";
import LoginPage from "../LoginPage";
import { LoginError, beginLogin, invalidSession, logout, openSession } from "./session";

type State = { allowed?: boolean; loading?: boolean; error?: string };

export default function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ loading: true });

  useEffect(() => {
    let active = true;
    const onInvalid = (event: Event) => setState({ error: (event as CustomEvent<string>).detail });
    window.addEventListener(invalidSession, onInvalid);
    openSession()
      .then((allowed) => {
        if (active) setState({ allowed });
      })
      .catch((error) => {
        if (!active) return;
        setState({
          error: error instanceof LoginError ? error.message : "Kunne ikke kontakte OfficeLab. Prøv igen.",
        });
      });
    return () => {
      active = false;
      window.removeEventListener(invalidSession, onInvalid);
    };
  }, []);

  if (state.allowed) return children;
  return (
    <LoginPage
      error={state.error}
      loading={state.loading}
      onLogout={state.error ? logout : undefined}
      onLogin={() => {
        setState({ loading: true });
        beginLogin().catch(() => setState({ error: "Login kunne ikke startes. Prøv igen." }));
      }}
    />
  );
}
