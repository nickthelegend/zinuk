import { useRouter } from "expo-router";
import React, { useEffect } from "react";

import { juno } from "../lib/api";
import { asset, explorer, FACTORY } from "../lib/chain";
import { loadMarkets } from "../lib/markets";
import { useApi } from "../lib/useApi";
import { LANDING_CSS } from "./landing-css";

/**
 * The web landing page, `/` on the web build.
 *
 * Plain DOM rather than React Native views: it is a marketing page, it needs
 * real headings, links and a CSS grid that reflows at 375px, and none of the app's screens are reused or restyled here. Native
 * builds never render it; `app/index.tsx` keeps the phone onboarding there.
 *
 * Every number on it is read from the Juno coin contracts on Stellar testnet through the
 * same `loadMarkets()` the feed uses. Until the read lands the figures say
 * "Reading testnet", and a failed read says so in words.
 */

const FONTS = "https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Urbanist:wght@400;500;600;700;800;900&display=swap";

/** 0.05312 → "0.0531"; 0.0000636 → "0.0000636". Four significant figures, never rounded to zero. */
function nearFigure(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  if (Math.abs(n) >= 1000) return Math.round(n).toLocaleString("en-US");
  return Number(n.toPrecision(4)).toString();
}

function Mark({ size = 28 }: { size?: number }) {
  return <img src={asset("/art/juno-heart.webp")} width={size} height={size} alt="" decoding="async" draggable={false} />;
}

function External() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Landing() {
  const router = useRouter();
  const markets = useApi(() => loadMarkets(), []);
  const posts = markets.data?.posts ?? null;

  useEffect(() => {
    if (typeof document === "undefined" || document.querySelector('link[data-juno="fonts"]')) return;
    const pre = document.createElement("link");
    pre.rel = "preconnect";
    pre.href = "https://fonts.gstatic.com";
    pre.crossOrigin = "anonymous";
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONTS;
    link.setAttribute("data-juno", "fonts");
    document.head.append(pre, link);
  }, []);

  const go = (path: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    router.push(path as never);
  };

  const failed = !!markets.error && !posts;
  // The figures come from Juno's API (an index of the factory's events): say which one is down.
  const down = failed && /^Juno's API is not reachable/.test(String(markets.error)) ? "Juno's API is offline" : "Testnet unreadable";
  const stat = (value: string | number | undefined) => (failed ? "—" : value === undefined ? "…" : String(value));
  const floors = posts?.reduce((n, c) => n + c.chain.floorVault, 0);
  const bids = posts?.reduce((n, c) => n + c.chain.sealedBids, 0);
  const top = posts ? [...posts].sort((a, b) => b.chain.floorVault - a.chain.floorVault).slice(0, 4) : null;

  return (
    <div className="jl" id="top">
      <style>{LANDING_CSS}</style>

      <header className="jl-nav">
        <a href="/" className="jl-brand" aria-label="Juno home"><Mark size={38} /><span>juno</span></a>
        <a href="/social" onClick={go("/(tabs)/social")} className="jl-pill jl-pill-white">Open app</a>
      </header>

      <main>
        <section className="jl-hero" aria-labelledby="jl-title">
          <div className="jl-stickers" aria-hidden="true">
            <img className="jl-st st-post" src={asset("/art/3d/juno-3d-postcoin.webp")} alt="" decoding="async" draggable={false} />
            <img className="jl-st st-env" src={asset("/art/3d/juno-3d-envelope.webp")} alt="" decoding="async" draggable={false} />
            <img className="jl-st st-heart" src={asset("/art/3d/juno-3d-heartcoin.webp")} alt="" decoding="async" draggable={false} />
          </div>
          <div className="jl-hero-copy">
            <h1 id="jl-title">Every post<br />is a coin<span className="jl-dot">.</span></h1>
            <a href="/social" onClick={go("/(tabs)/social")} className="jl-pill jl-pill-lime jl-pill-xl">Open Juno</a>
            <p className="jl-sub"><i className={`jl-pulse ${failed ? "is-off" : ""}`} />{failed ? down : "Stellar testnet, test money"}</p>
          </div>
        </section>

        <section className="jl-live" aria-labelledby="jl-live-title">
          <div className="jl-wrap">
            <h2 id="jl-live-title" className="jl-visually-hidden">Live figures</h2>
            <dl className="jl-stats">
              <div><dt>Posts</dt><dd>{stat(posts?.length)}</dd></div>
              <div><dt>Sealed bids</dt><dd>{stat(bids)}</dd></div>
              <div><dt>USDC in floors</dt><dd>{stat(floors !== undefined ? nearFigure(floors) : undefined)}</dd></div>
            </dl>
            {failed ? (
              <p className="jl-err" role="alert"><img className="jl-obj" src={asset("/art/3d/juno-3d-warning.webp")} width={64} height={64} alt="" aria-hidden="true" decoding="async" draggable={false} /><span>{markets.error}</span></p>
            ) : posts && posts.length === 0 ? null : (
              <ul className="jl-tape-row" aria-label="Posts with the most in their floor">
                {(top ?? []).map((c) => (
                  <li key={c.address}>
                    <a href={`/coin/${c.address}`} onClick={go(`/coin/${c.address}`)} className="jl-chip" aria-label={`${c.name}, ${nearFigure(c.chain.floorVault)} USDC in its floor`}>
                      <img src={juno.still(c.media) ?? asset("/art/3d/juno-3d-postcoin.webp")} alt="" loading="lazy" decoding="async" />
                      <span className="jl-chip-foot"><b>${c.symbol}</b><span>{nearFigure(c.chain.floorVault)} USDC</span></span>
                    </a>
                  </li>
                ))}
                {!posts ? [0, 1, 2, 3].map((i) => <li key={i}><span className="jl-chip jl-skel" /></li>) : null}
              </ul>
            )}
          </div>
        </section>

        <section className="jl-end" aria-label="Open Juno">
          <div className="jl-wrap jl-end-in">
            <h2>Post something.<br />Watch it trade.</h2>
            <a href="/social" onClick={go("/(tabs)/social")} className="jl-pill jl-pill-lime jl-pill-xl">Open Juno</a>
          </div>
        </section>
      </main>

      <footer className="jl-foot">
        <div className="jl-wrap jl-foot-row">
          <a href="#top" className="jl-brand" aria-label="Back to top"><Mark size={34} /><span>juno</span></a>
          {FACTORY ? <a className="jl-foot-link" href={explorer("address", FACTORY)} target="_blank" rel="noreferrer">On chain <External /></a> : <span className="jl-foot-link">Setup required: EXPO_PUBLIC_JUNO_FACTORY</span>}
        </div>
        <p className="jl-word" aria-hidden="true">juno</p>
      </footer>
    </div>
  );
}
