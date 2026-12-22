import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Asset } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  ContractHandle, claimMilestone, claimRaise, commitPrivate, draw, drand, enterSale, ensureTrustline, getRaise, launchSaft, position, refundVetoed, release, revealPrivate,
  roundTime, sealTicket, toUnits, veto, RAISE_STATUS, type Raise as R,
} from "@juno/sdk";
import { useNow } from "../components/feed";
import { Art, ErrorBox, I, Icon, Skeleton, Spinner, State, Tx } from "../components/ui";
import { useAsync } from "../lib/data";
import { acctUrl, countdown, short, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { raised, RaiseBar } from "./Launchpad";
import { PhaseStrip, UiArtImg } from "../components/kit";
import "./coin.css";
import { m as mm, reveal } from "../components/motion";

const TICKETS = "juno.tickets.v1";
type SavedTicket = { id: number; investor: string; amount: string; salt: string };
const loadTickets = (): SavedTicket[] => { try { return JSON.parse(localStorage.getItem(TICKETS) ?? "[]"); } catch { return []; } };

async function saftName(sac: string) {
  const c = await ContractHandle.connect(sac, {});
  const n = await c.read<string>("name");
  const [code, issuer] = n.split(":");
  return { code, issuer };
}

export default function Raise() {
  const { id = "0" } = useParams();
  const rid = Number(id);
  const nav = useNavigate();
  const w = useWallet();
  const now = useNow();
  const raise = useAsync(() => getRaise(rid), [rid], 10_000);
  const r = raise.data;
  const saft = useAsync(async () => (r ? saftName(r.params.saft) : null), [r?.params.saft]);
  const pos = useAsync(async () => (w.address ? position(rid, w.address) : null), [rid, w.address], 10_000);
  const beaconHas = useAsync(async () => (r ? !!(await drand.beaconRandomness(Number(r.params.lottery_round))) : false), [r?.params.lottery_round, r?.status], 15_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [privAmt, setPrivAmt] = useState("2");
  const [tickets, setTickets] = useState(1);
  const [evidence, setEvidence] = useState("");

  async function run(label: string, f: () => Promise<{ txHash: string } | null>) {
    setBusy(label);
    setErr(null);
    setTx(null);
    try {
      const out = await f();
      if (out) setTx(out.txHash);
      void raise.reload();
      void pos.reload();
      void beaconHas.reload();
      void w.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (raise.loading && !r) return <main className="page"><Skeleton h={260} /></main>;
  if (!r) return <main className="page"><div className="card"><State art="launch-rocket" title="No such raise" body={raise.error ?? undefined}><Link to="/app/launch" className="btn btn-lime">All raises</Link></State></div></main>;

  const p = r.params;
  const t = { privEnd: Number(p.private_end), pubStart: Number(p.public_start), pubEnd: Number(p.public_end), lottery: roundTime(Number(p.lottery_round)) };
  const isFounder = w.address === r.founder;
  const me = pos.data;
  const saved = loadTickets().find((x) => x.id === rid && x.investor === w.address);
  const stage = r.status !== 0 ? 4 : now < t.privEnd ? 0 : now < t.pubStart ? 1 : now < t.pubEnd ? 2 : 3;
  const nextMilestone = r.milestones.findIndex((m) => !m.released);
  const total = raised(r);
  const s = w.signer!;

  return (
    <main className="page wide">
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon d={I.back} /></button>
        <span className={`chip ${r.status === 4 ? "chip-pos" : r.status >= 2 ? "chip-neg" : "chip-ink"}`}>{RAISE_STATUS[r.status]}</span>
      </div>
      <div className="duo act-early">
        <div className="duo-main">
      <section className="card" style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Art name="launch-rocket" size={72} />
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 900, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{p.name}</h1>
            <span className="muted" style={{ fontWeight: 700, fontSize: 14 }}>by {short(r.founder, 4)} · raise #{r.id}</span>
          </div>
        </div>
        {p.demo && <div className="setup-box">DEMO config: windows are minutes and the holder veto window is {Number(p.veto_secs) < 120 ? `${Number(p.veto_secs)} seconds` : `${Number(p.veto_secs) / 60} minutes`}. A production raise uses 72 hours.</div>}
        <div className="stat-row">
          <div><b>{usd(total || r.private_committed + r.public_demand)}</b><span>{r.status === 2 || r.status === 3 ? "refunded to buyers" : total ? "raised" : "escrowed"} · USDC</span></div>
          <div><b>{usd(p.soft_cap, 0)}–{usd(p.hard_cap, 0)}</b><span>min–max</span></div>
          <div><b>{usd(p.price, 4)}</b><span>USDC per SAFT</span></div>
        </div>
        <RaiseBar r={r} />
        {saft.data && (
          <a className="chip" style={{ justifySelf: "start", textDecoration: "none" }} href={acctUrl(p.saft)} target="_blank" rel="noreferrer">
            <Icon d={I.lock} size={14} /> SAFT {saft.data.code} · {r.status === 4 ? "unfrozen, trades on the DEX" : "frozen until launch"}
          </a>
        )}
      </section>

      <PhaseStrip
        label="Raise schedule"
        now={stage}
        cells={[
          { label: "Private", sub: stage === 0 ? countdown(t.privEnd - now) : "sealed" },
          { label: "Reveal", sub: stage === 1 ? countdown(t.pubStart - now) : "opened" },
          { label: "Public", sub: stage === 2 ? countdown(t.pubEnd - now) : "tickets" },
          { label: "Lottery", sub: "drand" },
          { label: r.status === 2 ? "Refund" : r.status === 3 ? "Vetoed" : "Milestones", sub: p.demo ? "demo veto" : "72h veto" },
        ]}
      />

      {r.milestones.length > 0 && (
        <section className="card" style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <UiArtImg name="veto-shield" size={52} float={false} />
            <div><h2 className="sec-h">Milestones</h2><span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Holders with {p.veto_bps / 100}% of the SAFT can stop any release</span></div>
          </div>
          {r.milestones.map((m, i) => {
            const spec = p.milestones[i];
            const ends = Number(m.claimed_at) + Number(p.veto_secs);
            const inWindow = m.claimed_at > 0n && !m.released && now < ends;
            const vetoPct = r.saft_total > 0n ? Number((m.veto_weight * 10000n) / r.saft_total) / 100 : 0;
            return (
              <mm.div key={i} {...reveal(i)} className="well" style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <b className="art-line" style={{ gap: 8 }}><span className="ms-art"><UiArtImg name={m.released ? "milestone-unlock" : inWindow ? "hourglass" : "milestone-flag"} size={36} float={false} /></span>{i + 1}. {spec.title}</b>
                  <span className="mono">{spec.bps / 100}% {r.status >= 1 && ` · ${usd((r.escrow * BigInt(spec.bps)) / 10000n)} USDC`}</span>
                </div>
                <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
                  {m.released ? "Released to the founder" : r.status === 0 ? "Locked until the sale closes" : m.claimed_at === 0n ? "Not claimed yet" : inWindow ? `Veto window: ${countdown(ends - now)} left · ${vetoPct}% of SAFT has vetoed (stops at ${p.veto_bps / 100}%)` : "Window over: anyone can release it"}
                </span>
                {m.evidence && <a className="txlink" href={m.evidence} target="_blank" rel="noreferrer">Founder's evidence</a>}
                {r.status === 1 && isFounder && i === nextMilestone && m.claimed_at === 0n && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input className="input" placeholder="Link to evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
                    <button className="btn btn-ink" disabled={!!busy || !evidence.trim()} onClick={() => run("Claiming milestone…", () => claimMilestone(s, rid, i, evidence.trim()))}><span className="lime">Claim</span></button>
                  </div>
                )}
                {r.status === 1 && inWindow && me && me.saft > 0n && (
                  <button className="btn btn-line btn-sm" disabled={!!busy} onClick={() => run("Vetoing…", () => veto(s, rid, i))}>Veto with my {usd(me.saft)} SAFT</button>
                )}
                {r.status === 1 && m.claimed_at > 0n && !m.released && !inWindow && w.address && (
                  <button className="btn btn-lime btn-sm" disabled={!!busy} onClick={() => run("Releasing…", () => release(s, rid, i))}>Release</button>
                )}
              </mm.div>
            );
          })}
          {r.status === 1 && isFounder && nextMilestone === -1 && (
            <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Launching…", () => launchSaft(s, rid))}>Launch: unfreeze every holder</button>
          )}
        </section>
      )}
        </div>
        <div className="duo-side">
      <section className="ink-panel" style={{ display: "grid", gap: 12 }}>
        {stage === 0 && (
          <>
            <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Private round closes in</span>
            <div className="countdown mono">{countdown(t.privEnd - now)}</div>
            <p className="opening-copy">Private bids are hashes until close, so nobody can size theirs against anyone else's. Allowlisted addresses only. Every bid escrows the same {usd(p.private_cap)} USDC, so the deposit doesn't give your size away; what isn't filled comes back.</p>
            {me?.commitment ? (
              <div className="mybid"><b>Your private bid is sealed</b><span>escrow {usd(me.private_escrow)} USDC · open it after close, from this browser</span></div>
            ) : w.address ? (
              <>
                <label className="field composer"><span>Amount <em className="mono" style={{ fontStyle: "normal", opacity: 0.6 }}>USDC</em></span><input className="input mono" inputMode="decimal" value={privAmt} onChange={(e) => setPrivAmt(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
                <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Sealing…", async () => {
                  const amt = toUnits(privAmt);
                  if (amt <= 0n || amt > p.private_cap) throw new Error(`Bid between 0 and ${usd(p.private_cap)} USDC.`);
                  // Everyone escrows the same full private cap, so the deposit says nothing about the bid; the rest comes back at claim.
                  const lots = (p.private_cap + p.private_lot - 1n) / p.private_lot;
                  const sealed = sealTicket(w.address!, amt);
                  localStorage.setItem(TICKETS, JSON.stringify([...loadTickets().filter((x) => !(x.id === rid && x.investor === w.address)), { id: rid, investor: w.address!, amount: amt.toString(), salt: Buffer.from(sealed.salt).toString("hex") }]));
                  return commitPrivate(s, rid, sealed.commitment, lots * p.private_lot);
                })}>{busy ? <Spinner label={busy} /> : "Seal a private bid"}</button>
              </>
            ) : null}
          </>
        )}
        {stage === 1 && (
          <>
            <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Private bids open · public sale starts in</span>
            <div className="countdown mono">{countdown(t.pubStart - now)}</div>
            {me?.commitment && !me.private_amount && saved ? (
              <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Opening…", () => revealPrivate(s, rid, w.address!, BigInt(saved.amount), Buffer.from(saved.salt, "hex")))}>{busy ? <Spinner label={busy} /> : "Open my private bid"}</button>
            ) : (
              <p className="opening-copy">{me?.private_amount ? `Your private bid is open: ${usd(me.private_amount)} USDC.` : "Private bidders are opening their bids now."}</p>
            )}
          </>
        )}
        {stage === 2 && (
          <>
            <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Public sale closes in</span>
            <div className="countdown mono">{countdown(t.pubEnd - now)}</div>
            <p className="opening-copy">Tickets of {usd(p.ticket_size)} USDC, up to {p.max_tickets} each. If more is asked than is left, drand round {String(p.lottery_round)} shuffles who gets filled.</p>
            {me && me.tickets > 0 ? (
              <div className="mybid"><b>{me.tickets} ticket{me.tickets === 1 ? "" : "s"} in</b><span>{usd(me.public_paid)} USDC escrowed</span></div>
            ) : w.address ? (
              <>
                <label className="field composer"><span>Tickets <b className="mono">{tickets}</b></span><input type="range" min={1} max={p.max_tickets} value={tickets} onChange={(e) => setTickets(Number(e.target.value))} /></label>
                <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Entering…", () => enterSale(s, rid, tickets))}>{busy ? <Spinner label={busy} /> : `Enter with ${usd(p.ticket_size * BigInt(tickets))} USDC`}</button>
              </>
            ) : null}
          </>
        )}
        {stage === 3 && (
          <>
            <div className="opening-top">
              <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>Lottery · drand quicknet round {String(p.lottery_round)}</span>
              <UiArtImg name="randomness-orb" size={76} />
            </div>
            <div className="countdown mono">{now < t.lottery ? countdown(t.lottery - now) : beaconHas.data ? "Ready" : "Published"}</div>
            <p className="opening-copy">The round's BLS signature is checked on chain by the Lathra beacon, then its randomness orders the tickets. Anyone can do both.</p>
            {now >= t.lottery && w.address && (
              beaconHas.data ? (
                <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Drawing…", () => draw(s, rid))}>{busy ? <Spinner label={busy} /> : "Draw the lottery"}</button>
              ) : (
                <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Submitting the drand round…", () => drand.submitRound(s, Number(p.lottery_round)))}>{busy ? <Spinner label={busy} /> : "Bring the drand round on chain"}</button>
              )
            )}
          </>
        )}
        {stage === 4 && (
          <>
            <div className="opening-top">
              <span className="label" style={{ color: "rgba(243,247,238,0.6)" }}>{RAISE_STATUS[r.status]}</span>
              {r.status === 1 ? <UiArtImg name="milestone-unlock" size={84} /> : r.status === 2 || r.status === 3 ? <UiArtImg name="refund-coin" size={84} /> : null}
            </div>
            <p className="opening-copy">
              {r.status === 1 && `Raised ${usd(total)} USDC. ${usd(r.escrow - r.released)} is still locked, released milestone by milestone.`}
              {r.status === 2 && "The minimum wasn't reached. Everyone gets their USDC back plus a share of the founder's refund bonus."}
              {r.status === 3 && "Holders vetoed a milestone. The locked USDC goes back to holders, pro rata, plus the bonus."}
              {r.status === 4 && "Launched: every SAFT holder was unfrozen in one call. It trades on Stellar's DEX now."}
            </p>
            {me && !me.claimed && (me.accepted > 0n || me.private_escrow > 0n || me.public_paid > 0n) && (
              <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Claiming…", async () => {
                if (saft.data && r.status === 1) await ensureTrustline(w.keypair!, new Asset(saft.data.code, saft.data.issuer));
                return claimRaise(s, rid, w.address!);
              })}>{busy ? <Spinner label={busy} /> : r.status === 1 ? "Claim my SAFT and any refund" : "Claim my refund"}</button>
            )}
            {r.status === 3 && me && !me.vetoed_refund && me.saft > 0n && (
              <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Refunding…", () => refundVetoed(s, rid))}>{busy ? <Spinner label={busy} /> : "Take my share back"}</button>
            )}
          </>
        )}
        {!w.address && r.status === 0 && (
          <button className="btn btn-lime btn-block" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label="Making your wallet…" /> : "Make a wallet to take part"}</button>
        )}
        <ErrorBox error={err ?? w.error ?? null} />
        <Tx hash={tx} />
      </section>

      {me && (me.tickets > 0 || me.commitment || me.saft > 0n) && (
        <section className="card" style={{ display: "grid", gap: 8 }}>
          <h2 className="sec-h">You</h2>
          <div className="stat-row">
            <div><b>{usd(me.accepted)}</b><span>USDC filled</span></div>
            <div><b>{usd(me.saft)}</b><span>SAFT</span></div>
            <div><b>{me.claimed ? "yes" : "no"}</b><span>claimed</span></div>
          </div>
        </section>
      )}
        </div>
      </div>
    </main>
  );
}
