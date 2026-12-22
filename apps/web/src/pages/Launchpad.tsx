/**
 * Launchpad: every raise on the contract, and a form to start one. Starting a
 * raise issues a fresh SAFT asset (frozen by its auth flags), hands its admin
 * to the launchpad and locks the issuer, then opens the raise.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createRaise, getRaise, issueSaft, raiseCount, raiseFee, roundAt, isTestRaise, tooDear, toUnits, TESTNET, type Raise } from "@juno/sdk";
import { Art, ErrorBox, Sheet, Skeleton, Spinner, State } from "../components/ui";
import { SegmentBar, UiArtImg, type Seg } from "../components/kit";
import { useAsync } from "../lib/data";
import { usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { CountUp, MLink, reveal, tap } from "../components/motion";

export async function loadRaises(): Promise<Raise[]> {
  const n = await raiseCount();
  const all = await Promise.all(Array.from({ length: n }, (_, i) => getRaise(i + 1).catch(() => undefined)));
  return (all.filter(Boolean) as Raise[]).reverse();
}

export const raised = (r: Raise) => r.private_accepted + r.public_accepted;
const n = (u: bigint) => Number(u) / 1e7;

/** What the raise holds against its cap. Before the draw only the public tickets have a size; private bids are hidden until close. */
export function RaiseBar({ r, count = 40 }: { r: Raise; count?: number }) {
  const accepted = raised(r) > 0n;
  const parts: Seg[] = accepted
    ? [
        { value: n(r.private_accepted), tone: "lilac", label: `Private ${n(r.private_accepted).toLocaleString("en-US")}` },
        { value: n(r.public_accepted), tone: "ink", label: `Public ${n(r.public_accepted).toLocaleString("en-US")}` },
      ]
    : [{ value: n(r.public_demand), tone: "ink", label: `Public ${n(r.public_demand).toLocaleString("en-US")}` }];
  return (
    <SegmentBar count={count} total={n(r.params.hard_cap)} parts={parts} marks={[{ at: n(r.params.soft_cap), label: `min ${n(r.params.soft_cap).toLocaleString("en-US")}` }]} />
  );
}

export const STATUS = ["Open", "Funded", "Refunding", "Vetoed", "Launched"];
/** Our own example raises carry their label in the name, so the card shows it as a chip instead. */
const SAMPLE = / ?\(Juno sample\)$/i;
export const raiseName = (name: string) => name.replace(SAMPLE, "");
export const isSampleRaise = (name: string) => SAMPLE.test(name);

export function RaiseCard({ r, index = 0 }: { r: Raise; index?: number }) {
  const total = raised(r) || r.private_committed + r.public_demand;
  return (
    <MLink {...reveal(index)} {...tap} to={`/app/launch/${r.id}`} className="card raise-card">
      <div className="coinrow-top">
        <Art name="launch-rocket" size={64} float={false} />
        <div className="raise-name">
          <b>{raiseName(r.params.name)}</b>
          {(isSampleRaise(r.params.name) || r.params.demo) && <span className="chip chip-lilac">{isSampleRaise(r.params.name) ? "sample" : "demo"}</span>}
        </div>
        <span className={`chip ${r.status === 4 ? "chip-pos" : r.status === 3 || r.status === 2 ? "chip-neg" : r.status === 1 ? "chip-lime" : "chip-ink"}`}>{STATUS[r.status]}</span>
      </div>
      <div className="raise-nums">
        <div><b><CountUp value={Number(total)} format={(n) => usd(Math.round(n))} /></b><span>USDC {r.status === 2 || r.status === 3 ? "refunded" : raised(r) ? "raised" : "escrowed"}</span></div>
        <div><b>{r.investors}</b><span>{r.investors === 1 ? "investor" : "investors"}</span></div>
      </div>
      <RaiseBar r={r} count={32} />
    </MLink>
  );
}

function NewRaise({ onDone }: { onDone: (id: number) => void }) {
  const w = useWallet();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [allow, setAllow] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    if (!w.keypair || !w.signer) return;
    setErr(null);
    try {
      const list = allow.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      if (list.some((a) => !/^G[A-Z2-7]{55}$/.test(a))) throw new Error("Use Stellar addresses that start with G.");
      setBusy("Issuing your token (4 transactions)…");
      const saft = await issueSaft(w.keypair, code, TESTNET, TESTNET.launchpad, w.signer.onFee);
      setBusy("Opening the raise…");
      const now = Math.floor(Date.now() / 1000);
      // DEMO config: minutes instead of days so the whole flow fits in one sitting.
      const r = await createRaise(w.signer, {
        name, saft: saft.sac, quote: TESTNET.usdcSac, price: toUnits("0.01"),
        soft_cap: toUnits("20"), hard_cap: toUnits("40"), private_cap: toUnits("10"), private_lot: toUnits("1"),
        private_end: BigInt(now + 240), public_start: BigInt(now + 300), public_end: BigInt(now + 600),
        ticket_size: toUnits("2"), max_tickets: 5, lottery_round: BigInt(roundAt(now + 600) + 10),
        milestones: [{ bps: 4000, title: "Testnet beta" }, { bps: 6000, title: "Mainnet launch" }],
        veto_secs: 180n, veto_bps: 3000, refund_bonus: toUnits("2"), demo: true,
      }, [w.address!, ...list]);
      onDone(r.result);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <span className="chip chip-lilac" style={{ justifySelf: "start" }}>Demo raise: minutes, not days</span>
      <label className="field"><span>Project name</span><input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Token code</span><input className="input mono" value={code} maxLength={12} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label>
      <label className="field"><span>Who can join privately</span><textarea className="textarea mono" style={{ fontSize: 14 }} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="G… addresses" /></label>
      <div className="stat-row">
        <div><b>0.01</b><span>USDC each</span></div>
        <div><b>20–40</b><span>USDC goal</span></div>
        <div><b>2</b><span>USDC refund bonus</span></div>
      </div>
      <ErrorBox error={err} />
      <button className="btn btn-lime btn-block" disabled={!!busy || !name.trim() || !code || !w.keypair} onClick={go}>
        {busy ? <Spinner label={busy} /> : "Open the raise"}
      </button>
    </div>
  );
}

export default function Launchpad() {
  const w = useWallet();
  const nav = useNavigate();
  const raises = useAsync(loadRaises, [], 20_000);
  // Known before the form opens, not after it is filled in.
  const dear = useAsync(() => tooDear(raiseFee), [], 120_000);
  const [open, setOpen] = useState(false);
  const [tests, setTests] = useState(false);
  const hidden = (raises.data ?? []).filter((r) => isTestRaise(r.params.name)).length;
  const shown = (raises.data ?? []).filter((r) => tests || !isTestRaise(r.params.name));
  return (
    <main className="page wide">
      <div className="page-head">
        <h1>Launchpad</h1>
      </div>
      <section className="scene scene-ink launch-scene">
        <img src="/art/scenes/launch-scene.webp" alt="" aria-hidden="true" />
        <div>
          <h2>Launches holders can veto.</h2>
          {dear.data ? (
            <button className="btn btn-huge btn-dear" disabled>Raises cost too much today</button>
          ) : w.address ? (
            <button className="btn btn-lime btn-huge" onClick={() => setOpen(true)}>Start a raise</button>
          ) : (
            <button className="btn btn-lime btn-huge" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet"}</button>
          )}
          <ErrorBox error={w.error} />
        </div>
      </section>
      <ErrorBox error={raises.error} />
      {raises.loading && !raises.data ? (
        <Skeleton h={180} />
      ) : raises.data && shown.length === 0 ? (
        <div className="card"><State media={<UiArtImg name="coin-stack" size={120} />} title="No raises yet" /></div>
      ) : (
        <div className="raise-grid">{shown.map((r, i) => <RaiseCard key={r.id} r={r} index={i} />)}</div>
      )}
      {hidden > 0 && (
        <div className="also">
          <button type="button" aria-pressed={tests} onClick={() => setTests(!tests)}>{tests ? "Hide test runs" : `Show ${hidden} test runs`}</button>
        </div>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Start a raise" art={<UiArtImg name="rocket-rest" size={52} float={false} />}>
        <NewRaise onDone={(id) => { setOpen(false); nav(`/app/launch/${id}`); }} />
      </Sheet>
    </main>
  );
}
