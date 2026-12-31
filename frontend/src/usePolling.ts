import { useCallback, useEffect, useRef, useState } from "react";

type State<T> = { data: T | null; error: string | null; updated: Date | null; pending: boolean };
const initial = { data: null, error: null, updated: null, pending: true };

export function usePolling<T>(load: () => Promise<T>, intervalMs = 15000) {
  const [state, set] = useState<State<T>>(initial);
  const poll = useRef<() => void>(() => {});
  const refresh = useCallback(() => poll.current(), []);
  useEffect(() => {
    let disposed = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
      if (busy || disposed || document.hidden) return;
      clearTimeout(timer);
      busy = true;
      set((prev) => ({ ...prev, pending: true }));
      try {
        const data = await load();
        if (!disposed) set({ data, updated: new Date(), error: null, pending: false });
      } catch {
        if (!disposed)
          set((prev) => ({ ...prev, error: "Forbindelsen til OfficeLab blev afbrudt", pending: false }));
      } finally {
        busy = false;
        if (!disposed) timer = setTimeout(run, intervalMs);
      }
    }
    poll.current = run;
    set(initial);
    void run();
    document.addEventListener("visibilitychange", run);
    window.addEventListener("online", run);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("online", run);
    };
  }, [load, intervalMs]);
  return { ...state, refresh, loading: !state.data && state.pending };
}
