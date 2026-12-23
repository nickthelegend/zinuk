import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { txUrl } from "../lib/format";
import { offline, plain, useWaiting } from "../lib/quiet";
import { AnimatePresence, m, Pill, SPRING } from "./motion";
import { useReducedMotion } from "motion/react";
import { FeeDeclined } from "@juno/sdk";

type ArtName =
  | "money-home" | "gift-piece" | "bluesky-tip" | "dual-cam" | "launch-rocket" | "safe-ticket" | "lottery" | "call-creator" | "human-badge";

const ALT: Record<ArtName, string> = {
  "money-home": "A smiling phone sending a heart-shaped envelope to a little house",
  "gift-piece": "An open gift box with a gold bar and a coin inside",
  "bluesky-tip": "A lilac speech bubble with a butterfly on top",
  "dual-cam": "A camera next to a mirror showing its other side",
  "launch-rocket": "A lilac rocket lifting off beside a ladder",
  "safe-ticket": "A ticket with a padlock on it",
  lottery: "A lottery drum full of lilac and lime balls",
  "call-creator": "A phone ringing with a contact bubble",
  "human-badge": "A fingerprint badge with a check mark",
};

/** One of the ten new Juno Stellar pieces (ChatGPT image model), with size, alt and a gentle float. */
export function Art({ name, size = 120, float = true, delay = 0, className = "" }: { name: ArtName; size?: number; float?: boolean; delay?: 0 | 1 | 2 | 3; className?: string }) {
  return (
    <img
      src={`/art/new/${name}.png`}
      width={size}
      height={size}
      alt={ALT[name]}
      loading="lazy"
      decoding="async"
      className={`${float ? `float d${delay}` : ""} ${className}`}
      style={{ width: size, height: size, objectFit: "contain" }}
    />
  );
}

export function Icon({ d, size = 24, stroke = 2.2, fill = "none" }: { d: string; size?: number; stroke?: number; fill?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
export const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  chart: "M5 20V11M12 20V5M19 20v-7",
  plus: "M12 5v14M5 12h14",
  play: "M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5zM10 9l5 3-5 3z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  back: "M15 5l-7 7 7 7",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
  gift: "M4 11h16v10H4zM2 7h20v4H2zM12 7v14M12 7S10.5 3 8 3a2 2 0 0 0 0 4M12 7s1.5-4 4-4a2 2 0 0 1 0 4",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  copy: "M8 8h12v12H8zM4 16V4h12",
  ext: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  close: "M6 6l12 12M18 6 6 18",
  cam: "M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  flip: "M4 12a8 8 0 0 1 14-5l2-2v6h-6l2.5-2.5A5.5 5.5 0 0 0 6.5 12M20 12a8 8 0 0 1-14 5l-2 2v-6h6l-2.5 2.5A5.5 5.5 0 0 0 17.5 12",
  sound: "M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6",
  mute: "M4 9v6h4l5 4V5L8 9zM17 9l4 6M21 9l-4 6",
  rocket: "M12 15l-3-3c1-4 4-8 9-9-1 5-5 8-9 9M9 12l-4 1 2-4h4M12 15l-1 4 4-2v-4",
  check: "M5 12l5 5L20 7",
  bsky: "M12 11c-1.5-3-5-6.5-7-6.5-1.5 0-1.5 2 0 6 .8 2 3 2.6 5 2-3 .7-4 2.6-2 4.5C10 19 11.3 15 12 13c.7 2 2 6 4 4 2-1.9 1-3.8-2-4.5 2 .6 4.2 0 5-2 1.5-4 1.5-6 0-6-2 0-5.5 3.5-7 6.5z",
};

export function TabBar({ dark = false }: { dark?: boolean }) {
  const { pathname } = useLocation();
  const tabs: [string, string, string][] = [
    ["/app", I.home, "Launches"],
    ["/app/trade", I.chart, "Trade"],
    ["/app/post", I.plus, "Launch"],
    ["/app/reels", I.play, "Feed"],
    ["/app/me", I.user, "You"],
  ];
  return (
    <nav className={`tabbar has-pill ${dark ? "dark" : ""}`} aria-label="Zinuk">
      {tabs.map(([to, d, label]) => {
        const plus = to === "/app/post";
        const here = to === "/app" ? pathname === to || pathname.startsWith("/app/launch") || pathname.startsWith("/app/coin") : pathname.startsWith(to);
        return (
          <Link key={to} to={to} className={plus ? "plus" : ""} aria-label={label} aria-current={here ? "page" : undefined}>
            {here && !plus && <Pill id="tabbar-pill" />}
            <Icon d={d} size={plus ? 26 : 22} stroke={plus ? 2.8 : 2.2} />
            {!plus && <span className="tab-label">{label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sheet({ open, onClose, title, art, children }: { open: boolean; onClose: () => void; title: string; art?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  const still = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="scrim"
          className="sheet-scrim m-sheet"
          onClick={onClose}
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.18 } }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
        >
          <m.div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: still ? 0 : 40 }}
            animate={{ opacity: 1, y: 0, transition: SPRING }}
            exit={{ opacity: 0, y: still ? 0 : 40, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
          >
            <div className="grab" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div className="art-line" style={{ gap: 10, minWidth: 0 }}>
                {art}
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.015em" }}>{title}</h2>
              </div>
              <button className="icon-btn" style={{ background: "var(--surface-alt)" }} onClick={onClose} aria-label="Close">
                <Icon d={I.close} size={20} />
              </button>
            </div>
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

export function State({ art, media, title, body, children }: { art?: ArtName; media?: ReactNode; title: string; body?: ReactNode; children?: ReactNode }) {
  return (
    <div className="state">
      {media ?? (art && <Art name={art} size={132} />)}
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {children}
    </div>
  );
}

export function Tx({ hash, label = "On chain" }: { hash?: string | null; label?: string }) {
  if (!hash) return null;
  return (
    <a className="txlink" href={txUrl(hash)} target="_blank" rel="noreferrer">
      {label} <Icon d={I.ext} size={14} />
    </a>
  );
}

/** Backing out of a network cost isn't an error, so it says nothing. */
const CANCELLED = new FeeDeclined().message;
export function ErrorBox({ error }: { error?: string | null }) {
  return error && error !== CANCELLED ? <div className="error-box" role="alert">{plain(error)}</div> : null;
}

/** One line over whatever page is open while testnet doesn't answer. A single lost call says nothing. */
export function Quiet() {
  const waiting = useWaiting();
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!waiting) return setSaid(false);
    const t = setTimeout(() => setSaid(true), 2500);
    return () => clearTimeout(t);
  }, [waiting]);
  return <div className="quiet" role="status">{said && <span>{offline() ? "You're offline. Still trying." : "Testnet isn't answering. Still trying."}</span>}</div>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }} role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </span>
  );
}

export function Skeleton({ h = 120 }: { h?: number }) {
  return <div className="skeleton" style={{ height: h }} aria-hidden="true" />;
}
