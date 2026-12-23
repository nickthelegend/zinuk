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

/** What each transaction did, in words. The names on the left are the test run's own. */
const SAID: [string, string][] = [
  ["launch coin", "A coin launches"],
  ["A commits a sealed", "The first sealed bid"],
  ["B commits a sealed", "The second sealed bid"],
  ["settle at one", "Everybody pays one price: 0.002 USDC"],
  ["buys 20", "Twenty more coins bought"],
  ["redeems", "Ten coins paid out at the floor"],
  ["sender spends XLM", "A creator tipped 1 USDC, paid in XLM"],
  ["send 2 USDC home", "2 USDC sent home inside a video"],
  ["claim the gift", "The gift collected with a passkey"],
  ["passkey account sends", "0.5 USDC sent, network fee covered"],
  ["bind the DID", "A Bluesky account proves itself on chain"],
  ["claim the DID", "Its waiting tips paid out"],
  ["hand the SAC admin", "A startup puts its token on the launchpad"],
  ["submit drand round", "A public random number, checked on chain"],
  ["draw the lottery", "The draw decides who gets in"],
  ["release milestone 1", "First milestone paid, after time to veto"],
  ["launch: one call", "The startup launches and its tokens unlock"],
  ["SDEX", "Ten of its tokens go on sale"],
];
const said = (label: string) => SAID.find(([k]) => label.includes(k))?.[1] ?? label;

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
  const [samples, setSamples] = useState(false);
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
          title={<><h1>Bid blind.<br />Pay one price.</h1><p>Fair coin launches. Highest bids win, not fastest.</p></>}
        />
      </section>

      <main className="lp-rest">
        <section className="lp-wall">
          <div className="lp-head">
            <h2>Any clip can leap. {samples && <span className="chip chip-lilac">Samples</span>}</h2>
            <Link to="/app/post" className="btn btn-lime btn-huge">Launch yours</Link>
          </div>
          <Suspense fallback={null}><Wall onSamples={setSamples} /></Suspense>
        </section>

        <div className="lp-tiles">
          <section className="lp-tile t-send">
            <h2>Money home,<br />inside a video.</h2>
            <Link to="/app/send" className="btn btn-lime btn-huge">Send some</Link>
            <img src="/pond/frog-letter.webp" alt="" />
          </section>
          <section className="lp-tile t-tip">
            <h2>Tip anyone<br />on Bluesky.</h2>
            <Link to="/app/kol" className="btn btn-lime btn-huge">Tip someone</Link>
            <img src="/pond/frog-bud.webp" alt="" />
          </section>
          <section className="lp-tile t-raise">
            <h2>Startups<br />you can veto.</h2>
            <Link to="/app/launch" className="btn btn-lime btn-huge">See them</Link>
            <img src="/pond/startups-veto.webp" alt="" />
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
                <span role="cell">{said(t.label)}</span>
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
          <img src="/pond/frog-leap.webp" alt="" />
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
