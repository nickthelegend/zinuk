/**
 * One launch to try before anything else: four bids people and sample bidders
 * really made on testnet, and yours as the fifth. The price comes from
 * `ladder()`, the SDK's copy of the contract's own rule. Nothing is sent.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ladder, type Bid } from "@zinuk/sdk";
import { price } from "../lib/format";
import type { BudView, PondView } from "../pond/engine";
import { HoldButton, Pond, type PondEvent, type PondHandle } from "../pond/pond";
import { sound } from "../pond/sound";
import { StartOpening } from "./start";
import { I, Icon } from "./ui";
import { useWide } from "./wide";

/** The settled book of $PAPERBOA-ZEH, read from its contract on Dec 23 2026. */
const REAL = {
  id: "CCFV7ZW3Y7B5P46BCBTSQAOUKBTS2QIKTWPOKBU2DWTRNXXWEZG5YGB3",
  base: 10_000n,
  units: 200,
  bids: [["Fox", 85, 62_000n], ["Owl", 85, 45_000n], ["Duck", 85, 34_000n], ["Bunny", 45, 21_000n]] as [string, number, bigint][],
};
const YOU = "you";
const COINS = 60;
const book = (yours: bigint): Bid[] =>
  [...REAL.bids.slice(0, 2), [YOU, COINS, yours] as [string, number, bigint], ...REAL.bids.slice(2)].map(([bidder, amount, max_price]) => ({
    bidder, commitment: new Uint8Array(32) as Bid["commitment"], escrow: 0n, amount, max_price, revealed: true, allocated: 0, refund: 0n, claimed: false,
  }));

export function TryOut({ header, title }: { header: React.ReactNode; title: React.ReactNode }) {
  const pond = useRef<PondHandle>(null);
  const wide = useWide();
  // The bids stand below the words, however tall the words are on this screen.
  const words = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState(wide ? 262 : 214);
  useEffect(() => {
    const ro = new ResizeObserver(() => words.current && setHead(words.current.offsetTop + words.current.offsetHeight + 20));
    ro.observe(words.current!);
    return () => ro.disconnect();
  }, []);
  const [yours, setYours] = useState(50_000n);
  const [stage, setStage] = useState<"draft" | "sealed" | "settled">("draft");
  const [over, setOver] = useState(false);
  const bids = useMemo(() => book(yours), [yours]);
  const l = useMemo(() => ladder(bids, REAL.units), [bids]);
  const settled = stage === "settled";
  const view = useMemo((): PondView => ({
    base: REAL.base, units: REAL.units, settled, ladder: settled ? l : ladder([], REAL.units),
    buds: bids.map((b): BudView => {
      const me = b.bidder === YOU;
      return { id: b.bidder, name: me ? "You" : b.bidder, me, state: settled ? "opened" : me && stage === "draft" ? "draft" : "sealed", price: settled || me ? b.max_price : null, amount: settled || me ? b.amount : null };
    }),
  }), [bids, l, settled, stage]);
  const draft = useMemo(() => ({ price: yours, amount: COINS }), [yours]);

  const seal = useCallback(() => setStage((s) => (s === "draft" ? "sealed" : s)), []);
  useEffect(() => {
    if (stage !== "sealed") return;
    sound.sealed();
    const t = setTimeout(() => setStage("settled"), 900);
    return () => clearTimeout(t);
  }, [stage]);
  const onEvent = (e: PondEvent) => {
    if (e === "closed") seal();
    if (e === "catch") setOver(true);
  };
  const again = () => {
    setOver(false);
    setStage("draft");
    pond.current?.reset();
  };
  const row = l.rows.find((r) => r.bidder === YOU)!;
  const won = row.won > 0;
  return (
    <Pond view={view} draft={draft} onPrice={stage === "draft" ? setYours : undefined} onEvent={onEvent} handle={pond} loud top={head} bottom={wide ? 178 : 176}
      label={settled ? `Every bud opened. One price, ${price(l.price)} USDC. ${won ? `You won ${row.won} coins.` : "Your bid went under water."}` : `A pond with five lotus buds. Yours stands at ${price(yours)} USDC; the other four bids are sealed.`}>
      {header}
      <div className="lp-title" ref={words} data-away={stage !== "draft"}>{title}</div>
      {over && (
        <div className="lp-title lp-won" role="status">
          {won ? <h2>You won{" "}<br />{row.won} coins</h2> : <h2>Under water</h2>}
          <p>{won ? <>at <b className="mono">{price(l.price)} USDC</b></> : "Your money comes back."}</p>
        </div>
      )}
      <div className="lp-dock">
        {!over ? (
          <>
            <HoldButton pond={pond} disabled={stage !== "draft"} onDirect={seal}><Icon d={I.lock} size={20} /> {stage === "draft" ? "Hold to seal" : settled ? "Opening" : "Sealed"}</HoldButton>
            <Link to={`/app/coin/${REAL.id}`} className="lp-real">Practice round</Link>
          </>
        ) : (
          <div className="lp-next">
            <StartOpening label="Play it for real" />
            <button type="button" className="btn btn-huge lp-again" onClick={again}>Again</button>
          </div>
        )}
      </div>
    </Pond>
  );
}
