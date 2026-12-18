/**
 * Launchpad: every raise on the contract, and a form to start one. Starting a
 * raise issues a fresh SAFT asset (frozen by its auth flags), hands its admin
 * to the launchpad and locks the issuer, then opens the raise.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createRaise, getRaise, issueSaft, raiseCount, roundAt, toUnits, TESTNET, RAISE_STATUS, type Raise } from "@juno/sdk";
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
    : [{ value: n(r.public_demand), tone: "ink", label: `Public tickets ${n(r.public_demand).toLocaleString("en-US")}` }];
  return (
    <>
      <SegmentBar count={count} total={n(r.params.hard_cap)} parts={parts} marks={[{ at: n(r.params.soft_cap), label: "min" }]} />
      {!accepted && r.status === 0 && <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>Private bids: hidden until close</span>}
    </>
  );
}

export function RaiseCard({ r, index = 0 }: { r: Raise; index?: number }) {
  const total = raised(r) || r.private_committed + r.public_demand;
  return (
    <MLink {...reveal(index)} {...tap} to={`/app/launch/${r.id}`} className="card coinrow">
      <div className="coinrow-top">
        <Art name="launch-rocket" size={56} float={false} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <b className="ellipsis" style={{ display: "block", fontSize: 20 }}>{r.params.name}</b>
          <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}>#{r.id} · {r.params.demo ? "demo timings" : "72-hour veto"}</span>
        </div>
        <span className={`chip ${r.status === 4 ? "chip-pos" : r.status === 3 || r.status === 2 ? "chip-neg" : r.status === 1 ? "chip-lime" : "chip-ink"}`}>{["Open", "Funded", "Refunding", "Vetoed", "Launched"][r.status]}</span>
      </div>
      <RaiseBar r={r} count={32} />
      <div className="stat-row">
        <div><b><CountUp value={Number(total)} format={(n) => usd(Math.round(n))} /></b><span>{r.status === 2 || r.status === 3 ? "refunded · USDC" : raised(r) ? "raised · USDC" : "escrowed · USDC"}</span></div>
        <div><b>{usd(r.params.soft_cap)}</b><span>minimum</span></div>
        <div><b>{r.investors}</b><span>investors</span></div>
      </div>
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
      if (list.some((a) => !/^G[A-Z2-7]{55}$/.test(a))) throw new Error("Private-round list: Stellar G... addresses only.");
      setBusy("Issuing the SAFT asset and handing it to the launchpad (4 transactions)…");
      const saft = await issueSaft(w.keypair, code);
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
      <div className="setup-box">
        DEMO config: private round 4 min, public sale 5 min, a 3-minute holder veto window per milestone. Production raises use a 72-hour veto window; the contract refuses anything shorter unless the raise is marked demo, and the raise page says so.
      </div>
      <label className="field"><span>Project name</span><input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>SAFT code <em className="faint" style={{ fontStyle: "normal" }}>1-12 letters</em></span><input className="input mono" value={code} maxLength={12} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label>
      <label className="field"><span>Private round <em className="faint" style={{ fontStyle: "normal" }}>addresses, besides you</em></span><textarea className="textarea mono" style={{ fontSize: 13 }} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="G…" /></label>
      <div className="stat-row">
        <div><b>0.01</b><span>USDC per SAFT</span></div>
        <div><b>20–40</b><span>USDC min–max</span></div>
        <div><b>2</b><span>USDC refund bonus</span></div>
      </div>
      <ErrorBox error={err} />
      <button className="btn btn-lime btn-block" disabled={!!busy || !name.trim() || !code || !w.keypair} onClick={go}>
        {busy ? <Spinner label={busy} /> : "Issue SAFT and open the raise"}
      </button>
    </div>
  );
}

export default function Launchpad() {
  const w = useWallet();
  const nav = useNavigate();
  const raises = useAsync(loadRaises, [], 20_000);
  const [open, setOpen] = useState(false);
  return (
    <main className="page">
      <div className="page-head">
        <h1>Launchpad</h1>
        <button className="btn btn-ink btn-sm" onClick={() => setOpen(true)} disabled={!w.address}><span className="lime">Start a raise</span></button>
      </div>
      <section className="ink-panel" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <UiArtImg name="randomness-orb" size={84} />
          <h2 style={{ margin: 0, fontSize: 24, lineHeight: 1.05, fontWeight: 900, letterSpacing: "-0.03em" }}>Launches holders can veto.</h2>
        </div>
        <ul className="bullets">
          <li>SAFTs are a Stellar asset frozen by its own auth flags</li>
          <li>drand picks the public lottery; nobody can see the order early</li>
          <li>Money unlocks per milestone; holders can veto each one</li>
        </ul>
      </section>
      <ErrorBox error={raises.error} />
      {raises.loading && !raises.data ? (
        <Skeleton h={180} />
      ) : (raises.data ?? []).length === 0 ? (
        <div className="card"><State media={<UiArtImg name="coin-stack" size={120} />} title="No raises yet" body="Start one: it takes a SAFT code and a name." /></div>
      ) : (
        raises.data!.map((r, i) => <RaiseCard key={r.id} r={r} index={i} />)
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Start a raise" art={<UiArtImg name="rocket-rest" size={52} float={false} />}>
        <NewRaise onDone={(id) => { setOpen(false); nav(`/app/launch/${id}`); }} />
      </Sheet>
    </main>
  );
}
