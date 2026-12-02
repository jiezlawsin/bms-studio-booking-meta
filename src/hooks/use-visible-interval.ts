import { useEffect, useRef } from "react";

/** Same helper as studio-booking: runs `callback` every `intervalMs` only while the tab is
 *  visible, and once immediately when it becomes visible again. */
export function useVisibleInterval(callback: () => void, intervalMs: number, enabled = true) {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => {
    if (!enabled) return;
    let id: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (id === null) id = setInterval(() => ref.current(), intervalMs); };
    const stop = () => { if (id !== null) { clearInterval(id); id = null; } };
    const onVis = () => { if (document.visibilityState === "visible") { ref.current(); start(); } else stop(); };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVis);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
  }, [intervalMs, enabled]);
}
