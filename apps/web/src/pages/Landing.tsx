import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { factory, gifts, raiseCount, TESTNET } from "@juno/sdk";
import { More, Ticker } from "../components/kit";
import { Brand } from "../components/mark";
import { TryOut } from "../components/try-out";
import { short, txUrl, acctUrl } from "../lib/format";
import { ThemeSwitch } from "../lib/theme";
import { SoundSwitch } from "../pond/sound";
import deployments from "../../../../deployments/testnet.json";
import coinsRun from "../../../../deployments/e2e/2026-12-17T14-30-32-023Z-coins.json";
import giftsRun from "../../../../deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json";
import kolRun from "../../../../deployments/e2e/2026-12-17T14-29-25-111Z-kol.json";
import raiseRun from "../../../../deployments/e2e/2026-12-17T14-34-15-770Z-raise.json";
import "./landing.css";

const Wall = lazy(() => import("../components/wall"));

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

export function Landing() {
  const { c, err } = useCounters();
  const [all, setAll] = useState(false);
  return (
    <div className="lp">
      <section className="lp-pond">
        <TryOut
          header={
            <header className="lp-nav">
              <Link to="/" className="lp-logo" aria-label="Zinuk home"><Brand /></Link>
              <nav aria-label="Sections">
                <a href="#proof">Proof</a>
                <a href="/mobile/">Phone app</a>
              </nav>
              <span className="lp-tools"><SoundSwitch /><ThemeSwitch /></span>
              <Link to="/app" className="btn btn-lime">Open app</Link>
            </header>
          }
          title={<h1>Bid blind.<br />Pay one price.</h1>}
        />
      </section>

      <main className="lp-rest">
        <section className="lp-wall">
          <div className="lp-head">
            <h2>Any clip can leap.</h2>
            <Link to="/app/post" className="btn btn-lime btn-huge">Launch yours</Link>
          </div>
          <Suspense fallback={null}><Wall /></Suspense>
        </section>

        <div className="lp-tiles">
          <section className="lp-tile t-send">
            <h2>Money home,<br />inside a video.</h2>
            <Link to="/app/send" className="btn btn-lime btn-huge">Send some</Link>
            <img src="/pond/frog-letter.webp" alt="" loading="lazy" />
          </section>
          <section className="lp-tile t-tip">
            <h2>Tip anyone<br />on Bluesky.</h2>
            <Link to="/app/kol" className="btn btn-lime btn-huge">Tip someone</Link>
            <img src="/pond/frog-bud.webp" alt="" loading="lazy" />
          </section>
          <section className="lp-tile t-raise">
            <h2>Startups<br />you can veto.</h2>
            <Link to="/app/launch" className="btn btn-lime btn-huge">See them</Link>
            <img src="/pond/launch-pad-dim.webp" alt="" loading="lazy" />
          </section>
          <section className="lp-tile t-count" aria-label="Live from Stellar testnet">
            <dl>
              <div><dd>{c ? <Ticker value={c.coins} /> : "—"}</dd><dt>coins</dt></div>
              <div><dd>{c ? <Ticker value={c.gifts} /> : "—"}</dd><dt>gifts</dt></div>
              <div><dd>{c ? <Ticker value={c.raises} /> : "—"}</dd><dt>startups</dt></div>
            </dl>
            <p className={err ? "neg" : ""}>{err ? `Could not read testnet: ${err}` : "Live from testnet, our tests included"}</p>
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
      </main>

      <footer className="lp-foot">
        <div className="lp-leap">
          <h2>Your leap.</h2>
          <Link to="/app" className="btn btn-lime btn-huge">Open the app</Link>
          <img src="/pond/frog-leap.webp" alt="" loading="lazy" />
        </div>
        <div className="lp-foot-row">
          <Link to="/" className="lp-logo" aria-label="Zinuk home"><Brand size={38} /></Link>
          <span className="chip chip-lilac">Stellar testnet</span>
          <nav aria-label="Footer">
            <Link to="/app">Launches</Link>
            <Link to="/app/trade">Trade</Link>
            <a href="/mobile/">Phone app</a>
            <a href="#proof">Proof</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
