import { useEffect, useState } from "react";

/** Is the window at least this wide? */
export function useWide(min = 760) {
  const [wide, setWide] = useState(() => window.innerWidth >= min);
  useEffect(() => {
    const q = window.matchMedia(`(min-width: ${min}px)`);
    const f = () => setWide(q.matches);
    f();
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, [min]);
  return wide;
}
