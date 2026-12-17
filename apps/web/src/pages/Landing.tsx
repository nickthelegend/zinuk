import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { factory, gifts, raiseCount, TESTNET } from "@juno/sdk";
import { Art } from "../components/ui";
import { ObjectRow, Ticker, TxMarquee, UiArtImg } from "../components/kit";
import { short, txUrl, acctUrl } from "../lib/format";
import deployments from "../../../../deployments/testnet.json";
import coinsRun from "../../../../deployments/e2e/2026-12-17T14-30-32-023Z-coins.json";
import giftsRun from "../../../../deployments/e2e/2026-12-17T14-35-01-833Z-gifts.json";
import kolRun from "../../../../deployments/e2e/2026-12-17T14-29-25-111Z-kol.json";
import raiseRun from "../../../../deployments/e2e/2026-12-17T14-34-15-770Z-raise.json";
import "./landing.css";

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
  return (
    <div className="lp">
      <div className="lp-band" aria-hidden="true">
        <div className="lp-band-track">
          {Array.from({ length: 2 }).map((_, k) => (
            <span key={k}>
              LIVE ON STELLAR TESTNET · EVERY NUMBER HERE IS READ FROM CHAIN · SEALED-BID OPENINGS · MONEY HOME WITH A VIDEO · TIP ANY BLUESKY ACCOUNT · LAUNCHES HOLDERS CAN VETO ·&nbsp;
            </span>
          ))}
        </div>
      </div>

      <section className="lp-frame">
        <header className="lp-nav">
          <Link to="/" className="lp-logo" aria-label="Juno home">
            <img src="/art/juno-mark.webp" width={44} height={44} alt="" />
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
          <div className="lp-art a1"><Art name="dual-cam" size={150} delay={0} /></div>
          <div className="lp-art a2"><Art name="money-home" size={170} delay={1} /></div>
          <div className="lp-art a3"><Art name="bluesky-tip" size={130} delay={2} /></div>
          <div className="lp-art a4"><Art name="launch-rocket" size={150} delay={3} /></div>
          <div className="lp-art a5"><Art name="gift-piece" size={130} delay={1} /></div>
          <h1 className="lp-word">juno</h1>
          <p className="lp-tag">Post a moment. It becomes a coin.</p>
          <p className="lp-sub">Video moments that open with a sealed-bid auction. Money home with a video. Tips for any Bluesky account. On Stellar.</p>
          <div className="lp-ctas">
            <Link to="/app" className="btn btn-lime lp-cta">Open the app</Link>
            <a href="#proof" className="btn btn-line lp-cta">See every transaction</a>
            <a href="/mobile/" className="btn btn-line lp-cta">Phone app</a>
          </div>
        </div>
      </section>

      <section className="lp-bento" aria-label="Live testnet counters">
        <div className="bx bx-coins">
          <UiArtImg name="coin-face" size={120} delay={1} />
          <b>{c ? <Ticker value={c.coins} /> : "—"}</b>
          <span>moment coins launched</span>
        </div>
        <div className="bx bx-gifts">
          <img src="/art/kit/sticker-gift.png" width={110} height={110} alt="" className="float-s d2" />
          <b>{c ? <Ticker value={c.gifts} /> : "—"}</b>
          <span>videos sent home with money</span>
        </div>
        <div className="bx bx-raises">
          <UiArtImg name="randomness-orb" size={110} delay={3} />
          <b>{c ? <Ticker value={c.raises} /> : "—"}</b>
          <span>launchpad raises</span>
        </div>
        <div className="bx bx-note">
          <span className="label">{err ? "Could not read testnet" : c ? "Read from Stellar testnet just now" : "Reading Stellar testnet…"}</span>
          <p>{err ?? "Every number on this page comes from the contracts. The strip below is real transactions from our testnet runs; each one opens on stellar.expert."}</p>
        </div>
        <div className="bx bx-tx"><TxMarquee items={PROOF.slice(0, 14)} /></div>
      </section>

      <section className="lp-how" aria-labelledby="how-h">
        <h2 id="how-h">Four things Juno does.</h2>
        <ObjectRow
          items={[
            { art: <UiArtImg name="sealed-envelope" size={160} float={false} />, title: "Sealed-bid openings", line: "Bids are hashes until close. Every winner pays one price.", href: "#moments" },
            { art: <UiArtImg name="coin-stack" size={160} float={false} />, title: "A curve with a floor", line: "20% of every buy backs a vault any holder can redeem.", href: "#moments" },
            { art: <img src="/art/kit/sticker-home.png" width={160} height={160} alt="" />, title: "Money home", line: "USDC on a video, claimed with a passkey. No app.", href: "#money" },
            { art: <UiArtImg name="veto-shield" size={160} float={false} />, title: "Vetoable launches", line: "Money unlocks per milestone; holders can stop it.", href: "#launch" },
          ]}
        />
      </section>

      <section id="moments" className="lp-row">
        <div className="lp-copy">
          <span className="label">01 · Moments</span>
          <h2>Every moment opens with a sealed-bid auction.</h2>
          <p>
            Record with both cameras at once. Claude Haiku writes the title and caption from your frames. Posting launches the moment's own coin, and the
            first buyers bid blind: bids are hashes until the window closes, then everyone pays one clearing price. Bots can't see a bid to beat it.
          </p>
          <ul className="lp-list">
            <li>One price for every winner, no gas wars</li>
            <li>Then a 16-step curve, starting at the clearing price</li>
            <li>20% of every buy goes to a floor vault any holder can redeem against</li>
          </ul>
        </div>
        <div className="lp-visual lilac">
          <Art name="safe-ticket" size={220} />
          <div className="lp-mini">
            <div className="lp-step on"><i>1</i>Sealed bids</div>
            <div className="lp-step"><i>2</i>Reveal</div>
            <div className="lp-step"><i>3</i>One price</div>
            <div className="lp-step"><i>4</i>Curve + floor</div>
          </div>
        </div>
      </section>

      <section id="money" className="lp-row flip">
        <div className="lp-copy">
          <span className="label">02 · Money home</span>
          <h2>Send money home with a video.</h2>
          <p>
            Attach USDC to a moment and share a link. Whoever opens it makes a passkey, and the money lands in their own Stellar smart account. No app,
            no seed phrase, no XLM needed: Juno pays the fee. They can cash out at a Stellar anchor through SEP-24.
          </p>
          <ul className="lp-list">
            <li>Pay in XLM, they receive exact USDC (path payment)</li>
            <li>The link key only signs for the account that claims it</li>
            <li>Unclaimed gifts go back to the sender after expiry</li>
          </ul>
        </div>
        <div className="lp-visual sage">
          <Art name="money-home" size={210} delay={1} />
          <Art name="gift-piece" size={140} delay={2} className="lp-visual-2" />
        </div>
      </section>

      <section id="kol" className="lp-row">
        <div className="lp-copy">
          <span className="label">03 · Bluesky tips</span>
          <h2>Tip anyone on Bluesky. They claim it with a post.</h2>
          <p>
            Tips wait in a contract under the account's DID. To claim, the author posts <code className="mono">juno:&lt;address&gt;</code>. Juno's contract
            checks the DID's PLC log, the repo's signed commit and the Merkle path to that post, on chain. One proof is about 12 million instructions, 3% of a
            transaction's limit.
          </p>
        </div>
        <div className="lp-visual lilac">
          <Art name="bluesky-tip" size={220} delay={3} />
        </div>
      </section>

      <section id="launch" className="lp-row flip">
        <div className="lp-copy">
          <span className="label">04 · Launchpad</span>
          <h2>Launches holders can veto.</h2>
          <p>
            Pre-sale tokens (SAFTs) are a Stellar asset frozen by its own auth flags, with the raise contract as its admin. A drand round picks the public
            lottery winners. The founder unlocks money milestone by milestone, and holders can veto inside a 72-hour window. One call unfreezes every holder
            and the token trades on Stellar's DEX.
          </p>
          <ul className="lp-list">
            <li>Private round bids stay hidden until close</li>
            <li>Missed minimum: everyone is refunded, plus a bonus the founder staked</li>
          </ul>
        </div>
        <div className="lp-visual sage">
          <Art name="launch-rocket" size={200} delay={0} />
          <Art name="lottery" size={150} delay={2} className="lp-visual-2" />
        </div>
      </section>

      <section className="lp-row human">
        <div className="lp-copy">
          <span className="label">05 · Verified human</span>
          <h2>Proof of personhood: Setup required.</h2>
          <p>
            We looked for a proof-of-personhood credential a Soroban contract can verify on testnet today and found none (Human ID's SBTs are mainnet-only,
            World ID and Rarimo verify on EVM). So Juno shows no "verified" badge rather than a fake one.
          </p>
        </div>
        <div className="lp-visual lilac">
          <Art name="human-badge" size={180} delay={1} />
        </div>
      </section>

      <section id="proof" className="lp-proof">
        <h2>Every claim above has a transaction.</h2>
        <p className="muted">From the live testnet runs in <code className="mono">deployments/e2e/</code>. Each link opens stellar.expert.</p>
        <div className="lp-table" role="table">
          {PROOF.map((t) => (
            <a key={t.tx} role="row" href={txUrl(t.tx)} target="_blank" rel="noreferrer">
              <span role="cell">{t.label}</span>
              <span role="cell" className="mono">{t.tx.slice(0, 8)}…{t.tx.slice(-6)}</span>
            </a>
          ))}
        </div>
        <div className="lp-contracts">
          {(
            [
              ["Coin factory", deployments.factory.contract],
              ["Gifts + tips", deployments.gifts.contract],
              ["Kol (Bluesky)", deployments.kol.contract],
              ["Launchpad", deployments.launchpad.contract],
              ["drand beacon (Lathra)", TESTNET.beacon],
            ] as const
          ).map(([l, a]) => (
            <a key={a} href={acctUrl(a)} target="_blank" rel="noreferrer" className="chip">
              {l} · <span className="mono">{short(a, 5)}</span>
            </a>
          ))}
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-foot-cta">
          <div>
            <h2>Post a moment. It becomes a coin.</h2>
            <p>Make a testnet wallet in ten seconds. No real money.</p>
          </div>
          <Link to="/app" className="btn btn-lime lp-cta">Open the app</Link>
          <img src="/art/kit/sticker-rocket.png" width={140} height={140} alt="" className="float-s d1 lp-foot-art" />
        </div>
        <p className="muted">
          Stellar testnet only: no real money. MIT licensed. The <a href="/mobile/">phone app</a> (Expo, iOS, Android and web) runs the same contracts. Art generated with ChatGPT. Juno first shipped on NEAR and Avalanche; the drand beacon comes from
          Lathra and the anchor flow from Daka.
        </p>
      </footer>
    </div>
  );
}
