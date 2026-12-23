import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { factory, gifts, raiseCount, TESTNET } from "@zinuk/sdk";
import { More, Ticker } from "../components/kit";
import { Brand } from "../components/mark";
import { TryOut } from "../components/try-out";
import { useAsync } from "../lib/data";
import { short, txUrl, acctUrl } from "../lib/format";
import { ThemeSwitch } from "../lib/theme";
import { SoundSwitch } from "../pond/sound";
import deployments from "../../../../deployments/testnet.json";
import house from "../../../../deployments/full-house.json";
import samples from "../../../../deployments/samples.json";
import coinsRun from "../../../../deployments/e2e/2026-12-23T21-07-37-190Z-coins.json";
import giftsRun from "../../../../deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json";
import kolRun from "../../../../deployments/e2e/2026-12-23T21-11-08-434Z-kol.json";
import stoppedRun from "../../../../deployments/e2e/2026-12-23T22-08-33-965Z-closed-issuer.json";
import "./landing.css";

const Wall = lazy(() => import("../components/wall"));

/** What each transaction did, in words. The names on the left are the test runs' own. */
const SAID: [string, string][] = [
  ["launch coin", "A coin launches"],
  ["A commits a sealed", "The first sealed bid"],
  ["B commits a sealed", "The second sealed bid"],
  ["settle at one", "Both winners pay one price"],
  ["buys 20", "Twenty more coins bought"],
  ["redeems", "Ten coins paid out at the floor"],
  ["sender spends XLM", "A creator tipped 1 USDC, paid in XLM"],
  ["send 2 USDC home", "2 USDC sent home inside a video"],
  ["claim the gift", "The gift collected with a passkey"],
  ["passkey account sends", "0.5 USDC sent, network fee covered"],
  ["bind the DID", "Our Bluesky test identity, proved on chain"],
  ["claim the DID", "Its waiting tips paid out"],
  ["gave its admin", "A startup hands its token to the launchpad"],
  ["put drand round", "A public random number, checked on chain"],
  ["milestone 1 paid", "First step paid, nobody stopped it"],
];
type Tx = { label: string; tx: string };
const pick = (r: { txs: Tx[] }, words: string[]) => r.txs.filter((t) => words.some((w) => t.label.includes(w))).map((t) => ({ tx: t.tx, label: SAID.find(([k]) => t.label.includes(k))![1] }));
const boats = { txs: samples.raises.find((r) => r.code === "PBOAT")!.steps.map((s) => ({ label: s.did, tx: s.tx })) };
const PROOF: Tx[] = [
  { label: `${house.coin.winners} winners, one price, one transaction`, tx: house.coin.settle.tx },
  { label: `${house.raise.investors} investors' tokens unlocked at once`, tx: house.raise.launch.tx },
  ...stoppedRun.txs.filter((t) => t.label === "Anna stops the money").map((t) => ({ label: "An investor stops a founder's money", tx: t.tx })),
  ...stoppedRun.txs.filter((t) => t.label === "Anna takes their share back").map((t) => ({ label: "And takes their share back", tx: t.tx })),
  ...pick(giftsRun, ["claim the gift"]),
  ...pick(kolRun, ["bind the DID", "claim the DID"]),
  ...pick(coinsRun, ["launch coin", "commits a sealed", "settle at one", "buys 20", "redeems"]),
  ...pick(giftsRun, ["sender spends XLM", "send 2 USDC home", "passkey account sends"]),
  ...pick(boats, ["gave its admin", "put drand round", "milestone 1 paid"]),
];

/** How many of each there are on testnet right now. */
const count = async () => {
  const [f, g, raises] = await Promise.all([factory(), gifts(), raiseCount()]);
  const [coins, next] = await Promise.all([f.read<number>("count"), g.read<bigint>("next_id")]);
  return { coins: Number(coins), gifts: Number(next) - 1, raises: Number(raises) };
};

export function Landing() {
  const { data: c, error: err } = useAsync(count, []);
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
