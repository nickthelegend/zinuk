import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { factory, gifts, raiseCount, TESTNET } from "@juno/sdk";
import { Art } from "../components/ui";
import { More, Ticker, UiArtImg } from "../components/kit";
import { short, txUrl, acctUrl } from "../lib/format";
import deployments from "../../../../deployments/testnet.json";
import coinsRun from "../../../../deployments/e2e/2026-12-17T14-30-32-023Z-coins.json";
import giftsRun from "../../../../deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json";
import kolRun from "../../../../deployments/e2e/2026-12-17T14-29-25-111Z-kol.json";
import raiseRun from "../../../../deployments/e2e/2026-12-17T14-34-15-770Z-raise.json";
import "./landing.css";

const LandingOpening = lazy(() => import("../components/last-opening"));

type Run = { txs: { label: string; tx: string; note?: string | null }[] };
const pick = (r: Run, words: string[]) => r.txs.filter((t) => words.some((w) => t.label.includes(w)));
const PROOF = [
  ...pick(coinsRun as Run, ["launch coin", "commits a sealed", "settle at one", "buys 20", "redeems"]),
  ...pick(giftsRun as Run, ["sender spends XLM", "send 2 USDC home", "claim the gift", "passkey account sends"]),
  ...pick(kolRun as Run, ["bind the DID", "claim the DID"]),
  ...pick(raiseRun as Run, ["hand the SAC admin", "submit drand round", "draw the lottery", "release milestone 1", "launch: one call", "SDEX"]),
];

function useCounters() {
  const [c, setC] = useState<{ coins: number; gifts: number; raises: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const [f, g, raises] = await Promise.all([factory(), gifts(), raiseCount()]);
        const [coins, next] = await Promise.all([f.read<number>("count"), g.read<bigint>("next_id")]);
        setC({ coins: Number(coins), gifts: Number(next) - 1, raises: Number(raises) });
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
  }, []);
  return { c, err };
}

const NAV: [string, string][] = [
  ["#moments", "Moments"],
  ["#money", "Money home"],
  ["#kol", "Bluesky tips"],
  ["#launch", "Launchpad"],
  ["#proof", "Proof"],
];

export function Landing() {
  const { c, err } = useCounters();
  const [all, setAll] = useState(false);
  return (
    <div className="lp">
      <section className="lp-frame">
        <header className="lp-nav">
          <Link to="/" className="lp-logo" aria-label="Juno home">
            <img src="/art/juno-mark.webp" width={60} height={60} alt="" />
          </Link>
          <nav aria-label="Sections">
            {NAV.map(([h, l]) => (
              <a key={h} href={h} className="lp-pill">
                {l}
              </a>
            ))}
          </nav>
          <Link to="/app" className="lp-pill lp-pill-ink">
            Open app
          </Link>
        </header>

        <div className="lp-hero">
          <div className="lp-art a1"><Art name="dual-cam" size={320} delay={0} /></div>
          <div className="lp-art a2"><Art name="money-home" size={340} delay={1} /></div>
          <h1 className="lp-word">juno</h1>
          <p className="lp-tag">Post a moment. It becomes a coin.</p>
          <div className="lp-art a3"><Art name="launch-rocket" size={260} delay={3} /></div>
          <div className="lp-art a4"><Art name="bluesky-tip" size={240} delay={2} /></div>
          <div className="lp-ctas">
            <Link to="/app" className="btn btn-lime lp-cta">Open the app</Link>
            <a href="/mobile/" className="btn btn-line lp-cta">Phone app</a>
            <a href="#proof" className="btn btn-line lp-cta">See the proof</a>
          </div>
        </div>
      </section>

      <section className="lp-count" aria-label="Live testnet counters">
        <div className="bx bx-coins">
          <UiArtImg name="coin-face" size={170} delay={1} />
          <b>{c ? <Ticker value={c.coins} /> : "—"}</b>
          <span>coins launched</span>
        </div>
        <div className="bx bx-gifts">
          <UiArtImg name="open-envelope" size={170} delay={2} />
          <b>{c ? <Ticker value={c.gifts} /> : "—"}</b>
          <span>gifts sent</span>
        </div>
        <div className="bx bx-raises">
          <UiArtImg name="randomness-orb" size={170} delay={3} />
          <b>{c ? <Ticker value={c.raises} /> : "—"}</b>
          <span>raises</span>
        </div>
        <p className={err ? "neg" : ""}>{err ? `Could not read testnet: ${err}` : "Live from Stellar testnet, our test runs included."}</p>
      </section>

      <section id="moments" className="lp-panel lp-open">
        <h2>Bid blind.<br />Pay one price.</h2>
        <Suspense fallback={null}><LandingOpening /></Suspense>
        <Link to="/app" className="btn btn-lime lp-cta">Try an opening</Link>
      </section>

      <section id="money" className="lp-panel scene scene-lilac">
        <img src="/art/scenes/send-scene.webp" alt="" aria-hidden="true" loading="lazy" />
        <div>
          <h2>Money home, inside a video.</h2>
          <Link to="/app/send" className="btn btn-ink lp-cta"><span className="lime">Send some</span></Link>
        </div>
      </section>

      <div className="lp-pair">
        <section id="kol" className="lp-panel lp-half sage">
          <h2>Tip anyone on Bluesky.</h2>
          <Art name="bluesky-tip" size={380} delay={3} />
          <Link to="/app/kol" className="btn btn-ink lp-cta"><span className="lime">Tip someone</span></Link>
        </section>
        <section id="launch" className="lp-panel lp-half ink">
          <h2>Launches holders can veto.</h2>
          <Art name="launch-rocket" size={380} delay={0} />
          <Link to="/app/launch" className="btn btn-lime lp-cta">See the raises</Link>
        </section>
      </div>

      <section id="proof" className="lp-proof">
        <h2>Every claim has a transaction.</h2>
        <div className="lp-table" role="table" aria-label="Testnet transactions">
          {(all ? PROOF : PROOF.slice(0, 6)).map((t) => (
            <a key={t.tx} role="row" href={txUrl(t.tx)} target="_blank" rel="noreferrer">
              <span role="cell">{t.label}</span>
              <span role="cell" className="mono">{t.tx.slice(0, 8)}…{t.tx.slice(-6)}</span>
            </a>
          ))}
        </div>
        {!all && <button type="button" className="btn btn-ghost lp-all" onClick={() => setAll(true)}>All {PROOF.length}</button>}
        <div className="card more-card lp-contracts">
          <More label="Contracts">
            <div className="lp-table">
              {(
                [
                  ["Coin factory", deployments.factory.contract],
                  ["Gifts and tips", deployments.gifts.contract],
                  ["Bluesky claims", deployments.kol.contract],
                  ["Launchpad", deployments.launchpad.contract],
                  ["drand beacon, by Lathra", TESTNET.beacon],
                ] as const
              ).map(([l, a]) => (
                <a key={a} href={acctUrl(a)} target="_blank" rel="noreferrer">
                  <span>{l}</span>
                  <span className="mono">{short(a, 5)}</span>
                </a>
              ))}
            </div>
          </More>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-foot-cta">
          <h2>Post your first moment.</h2>
          <Link to="/app" className="btn btn-lime lp-cta">Open the app</Link>
          <img src="/art/new/dual-cam.png" width={420} height={420} alt="" loading="lazy" className="lp-foot-art" />
        </div>
        <div className="lp-foot-row">
          <Link to="/" className="lp-foot-logo" aria-label="Juno home"><img src="/art/juno-mark.webp" width={40} height={40} alt="" /><span>juno</span></Link>
          <span className="chip chip-ink"><span className="dot" /> Stellar testnet</span>
          <nav aria-label="Footer">
            <Link to="/app">App</Link>
            <a href="/mobile/">Phone app</a>
            <Link to="/app/trade">Coins</Link>
            <a href="#proof">Proof</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
