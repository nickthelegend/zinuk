import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { AnimatePresence, cubicBezier, PresenceContext, type HTMLMotionProps, LazyMotion, m, MotionConfig, useInView, useReducedMotion } from "motion/react";

/**
 * Juno's motion, in one place. Motion only: nothing here sets a colour, a size
 * or a font. `MotionConfig reducedMotion="user"` drops every transform when
 * the OS asks for less movement; opacity still carries "this arrived".
 *
 * The animation features (layout, layoutId, gestures) load as their own chunk
 * after first paint, so the entry bundle carries only the small `m` renderer.
 */
const features = () => import("./motion-features").then((r) => r.default);

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** cubic-bezier(0.23, 1, 0.32, 1), sampled for the count-up tween. */
const easeOut = cubicBezier(...EASE_OUT);
export const SPRING = { type: "spring", stiffness: 400, damping: 34 } as const;

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/** Route change: fade with a 6 px rise in, a quick fade out. */
export function RouteFade({ id, children }: { id: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <AnimatePresence mode="wait">
      <m.div
        key={id}
        initial={{ opacity: 0, y: still ? 0 : 6 }}
        animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
      >
        {/* The page's own cards, sheets and layout rows are not part of the route's presence:
            without this boundary a mid-flight layout animation can hold the route exit open. */}
        <PresenceContext.Provider value={null}>{children}</PresenceContext.Provider>
      </m.div>
    </AnimatePresence>
  );
}

/**
 * First reveal of a card, row or tile. Stagger 40 ms, capped at 8: the 9th
 * item and later appear at once. `once`, so scrolling back never replays it.
 */
export function reveal(i: number) {
  if (i >= 8) return {};
  const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    initial: still ? { opacity: 0 } : { opacity: 0, y: 8 },
    whileInView: still ? { opacity: 1 } : { opacity: 1, y: 0 },
    viewport: { once: true, margin: "0px 0px -24px 0px" },
    transition: { duration: 0.24, ease: EASE_OUT, delay: i * 0.04 },
  } as const;
}

/** Press and hover for a tappable card or row (hover lift only on real pointers). */
export const tap = { whileTap: { scale: 0.97 }, transition: { duration: 0.14, ease: EASE_OUT } } as const;

export function useFinePointer() {
  const [fine, setFine] = useState(false);
  useEffect(() => setFine(window.matchMedia("(hover: hover) and (pointer: fine)").matches), []);
  return fine;
}

/** The shared indicator that glides between tabs and segments. Sits behind the label. */
export function Pill({ id, className = "" }: { id: string; className?: string }) {
  // Layout animations ignore MotionConfig's reduced motion, so the glide is switched off here.
  const still = useReducedMotion();
  return <m.span layoutId={still ? undefined : id} className={`m-pill ${className}`} aria-hidden="true" transition={{ type: "spring", stiffness: 500, damping: 40 }} />;
}

/**
 * Counts a real figure up from 0 the first time it is on screen. Static under
 * reduced motion, and once only: later updates of the value show at once.
 */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduced = useReducedMotion();
  const played = useRef(false);
  const [shown, setShown] = useState(reduced ? value : 0);
  useEffect(() => {
    if (!Number.isFinite(value)) return;
    if (reduced || played.current) {
      setShown(value);
      return;
    }
    if (!inView) return;
    played.current = true;
    // A plain rAF tween on the same ease-out curve keeps the full `animate` engine out of the entry bundle.
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      setShown(p < 1 ? value * easeOut(p) : value);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, inView, reduced]);
  return <span ref={ref} style={{ fontVariantNumeric: "tabular-nums" }}>{format(shown)}</span>;
}

/** A short emphasis when a status lands (pending → confirmed / refused). */
export function Landed({ children, className = "", role }: { children: ReactNode; className?: string; role?: string }) {
  const still = useReducedMotion();
  return (
    <m.div
      className={className}
      role={role}
      initial={{ opacity: 0, scale: still ? 1 : 0.96 }}
      animate={{ opacity: 1, scale: still ? 1 : [0.96, 1.02, 1] }}
      transition={{ duration: 0.32, ease: EASE_OUT }}
    >
      {children}
    </m.div>
  );
}

/** A router Link that can take motion props (for tappable tiles and rows). */
type MLinkProps = LinkProps & Omit<HTMLMotionProps<"a">, keyof LinkProps>;
const MotionLink = m.create(Link) as unknown as (p: MLinkProps) => ReactElement;
export function MLink(props: MLinkProps) {
  return <MotionLink {...props} />;
}

export { AnimatePresence, m };
