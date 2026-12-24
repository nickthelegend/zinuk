/**
 * A sample startup that one person can stop: 2 test USDC in, our founder claims
 * a step that isn't done, one press stops it, and the money is back. The raise
 * is an ordinary one on testnet. Our server only plays the founder and two small
 * investors (apps/api/src/stop.ts); every press here is the visitor's own.
 */
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getRaise, refundVetoed, toUnits, veto, type Position, type Raise } from "@zinuk/sdk";
import { api, type StopRun } from "../lib/api";
import { countdown, usd } from "../lib/format";
import { sealPrivate } from "../lib/tickets";
import { useWallet } from "../lib/wallet";
import { useNow } from "./feed";
import { Art, ErrorBox, Skeleton, Spinner, Tx, type ArtName } from "./ui";

const YOURS = 2;

/** One press: a wallet if there is none, a startup of your own, and your 2 USDC in it. */
export function StopButton() {
  const nav = useNavigate();
  const w = useWallet();
  const latest = useRef(w);
  latest.current = w;
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    const from = window.location.pathname, here = () => window.location.pathname === from;
    setErr(null);
    try {
      setStep("Getting your test USDC");
      await w.ready(YOURS);
      const { address, signer } = latest.current;
      if (!address || !signer) throw new Error("There is no wallet yet. Try again.");
      if (!here()) return;
      setStep("Opening a startup…");
      const { id } = await api.openStop(address);
      setStep(`Putting in ${YOURS} USDC…`);
      // It is open either way, so a payment that failed is said on its page, where it can be tried again.
      const failed = await (async () => {
        const r = await getRaise(id);
        if (!r) throw new Error("The startup isn't on testnet yet.");
        await sealPrivate(signer, id, r.params, toUnits(String(YOURS)));
      })().then(() => null, (e: Error) => e.message);
      if (here()) nav(`/app/launch/${id}`, { state: { failed } });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStep(null);
    }
  }
  return (
    <>
      <button type="button" className="btn btn-lime btn-huge" disabled={!!step} onClick={() => void go()}>{step ? <Spinner label={step} /> : `Put in ${YOURS} test dollars`}</button>
      <ErrorBox error={err} />
    </>
  );
}

type Do = (label: string, f: () => Promise<{ txHash: string } | null>) => Promise<boolean>;
/** About how long after its lottery number is out our founder asks for money. */
const ASKS_AFTER = 18;
export const isIn = (me: Position) => !!me.commitment || me.tickets > 0;

/** What the visitor sees of it, one thing at a time. */
export function StopPanel({ r, me, times, busy, run }: { r: Raise; me: Position | null; times: { privEnd: number; pubStart: number; pubEnd: number; lottery: number }; busy: string | null; run: Do }) {
  const w = useWallet();
  const now = useNow();
  const s = w.signer!;
  const first = r.milestones[0];
  const amount = usd(me && me.accepted > 0n ? me.accepted : toUnits(String(YOURS))).replace(/\.00$/, "");
  const act = (label: string, name: string, f: () => Promise<{ txHash: string } | null>) => (
    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => void run(name, f)}>{busy ? <Spinner label={busy} /> : label}</button>
  );

  if (me?.vetoed_refund) return (
    <End art="wallet" title={`Your ${amount} USDC are back`}>
      <Link to="/app/launch" className="btn btn-lime btn-block">All startups</Link>
    </End>
  );
  if (r.status === 3) return <End art="stone-cracked" title="You stopped it">{act(`Take my ${amount} USDC back`, "Taking it back…", () => refundVetoed(s, r.id))}</End>;
  if (r.status === 1 && first && first.claimed_at > 0n) return (
    <End art="frog-veto" title={`“${first.evidence}”`}>
      <p>Our founder wants {usd((r.escrow * BigInt(r.params.milestones[0]!.bps)) / 10_000n)} USDC. Nothing is done.</p>
      {act("Stop it", "Stopping it…", () => veto(s, r.id, 0))}
    </End>
  );
  if (!me) return <Skeleton h={320} />;
  // Whoever missed the private round would have a few seconds in the public one. A fresh startup is quicker, and this one costs nobody anything.
  if (!isIn(me)) return r.status === 0 && now < times.privEnd - 6 ? (
    <Wait art="lantern" label="Not in yet" time={`${amount} USDC`}>
      {act(`Put in ${amount} USDC`, "Putting it in…", () => sealPrivate(s, r.id, r.params, toUnits(String(YOURS))))}
    </Wait>
  ) : <End art="lantern" title="Too late for this one"><StopButton /></End>;
  const left = times.lottery + ASKS_AFTER - now;
  return (
    <Wait art="frog-count" label="Our founder asks for money in" time={left > 0 ? countdown(left) : left > -60 ? "Any second" : "Late"}>
      <div className="mybid"><b>{amount} USDC in</b><span>{me.private_amount || me.tickets ? "Locked until a step is done" : "Stay here until it counts"}</span></div>
    </Wait>
  );
}
const End = ({ art, title, children }: { art: ArtName; title: string; children: React.ReactNode }) => (
  <div className="raise-end stop-end"><Art name={art} size={240} /><h2>{title}</h2>{children}</div>
);
const Wait = ({ art, label, time, children }: { art: ArtName; label: string; time: string; children: React.ReactNode }) => (
  <>
    <div className="opening-top"><div><span className="opening-lead">{label}</span><div className="countdown mono">{time}</div></div><Art name={art} size={96} /></div>
    {children}
  </>
);

const SAID: Record<StopRun["steps"][number]["kind"], (who: string) => string> = {
  open: () => "Our founder opened it",
  invest: (who) => `${who} put in 0.20`,
  draw: () => "The sale closed",
  claim: () => "Our founder asked for money",
  stopped: () => "You stopped it",
  refund: (who) => `${who} took 0.20 back`,
  error: () => "Testnet is slow",
};
/** Everything our accounts did, newest first. */
export const StopSteps = ({ run }: { run: StopRun }) => (
  <section className="card">
    <ol className="steps-list" reversed>
      {[...run.steps].reverse().map((x) => <li key={x.at + x.who}>{SAID[x.kind](x.who)}<Tx hash={x.txHash} /></li>)}
    </ol>
  </section>
);
