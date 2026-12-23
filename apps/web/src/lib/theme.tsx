/** Night pond or lilac dawn. It follows the system until somebody presses the switch; index.html sets it before the first paint. */
import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "../components/ui";

export type Theme = "dark" | "light";
const KEY = "zinuk.theme";
const light = window.matchMedia("(prefers-color-scheme: light)");
const listeners = new Set<() => void>();

const chosen = (): Theme | null => {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch {
    return null;
  }
};
const now = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
function show(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = t === "light" ? "#f1ebff" : "#0e0720";
  listeners.forEach((f) => f());
}
light.addEventListener("change", () => chosen() ?? show(light.matches ? "light" : "dark"));

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* a private window: it holds until the page closes */
  }
  show(t);
}
export function useTheme(): Theme {
  return useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), now);
}

const SUN = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4";
const MOON = "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z";
export function ThemeSwitch({ className = "icon-btn" }: { className?: string }) {
  const t = useTheme();
  // Another tab may have changed it.
  useEffect(() => {
    const f = (e: StorageEvent) => e.key === KEY && show(chosen() ?? (light.matches ? "light" : "dark"));
    window.addEventListener("storage", f);
    return () => window.removeEventListener("storage", f);
  }, []);
  return (
    <button type="button" className={className} onClick={() => setTheme(t === "dark" ? "light" : "dark")} aria-label={t === "dark" ? "Light theme" : "Dark theme"}>
      <Icon d={t === "dark" ? SUN : MOON} size={20} />
    </button>
  );
}
