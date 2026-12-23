import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Asset } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  ContractHandle, claimMilestone, claimRaise, commitPrivate, draw, drand, enterSale, ensureTrustline, getRaise, investors, launchSaft, position, refundVetoed, release, revealPrivate,
  roundTime, sealTicket, toUnits, veto,
} from "@zinuk/sdk";
import { useNow } from "../components/feed";
import { Art, ErrorBox, I, Icon, Skeleton, Spinner, State, Tx, type ArtName } from "../components/ui";
import { useAsync } from "../lib/data";
import { saveTicket, ticketFor, type SavedTicket } from "../lib/tickets";
import { acctUrl, clock, countdown, usd } from "../lib/format";
import { useWallet } from "../lib/wallet";
import { isSampleRaise, raised, RaiseBar, raiseName, STATUS } from "../components/startups";
import { PhaseStrip, Slider } from "../components/kit";
import { Scene } from "../components/scene";
import "./coin.css";
import { m as mm, reveal } from "../components/motion";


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
  // The contract goes by the last closed ledger's time, a few seconds behind this clock.
  const now = useNow() - 8;
  const raise = useAsync(() => getRaise(rid), [rid], 10_000);
  const r = raise.data;
  const saft = useAsync(async () => (r ? saftName(r.params.saft) : null), [r?.params.saft], 30_000);
  const pos = useAsync(async () => (w.address ? position(rid, w.address) : null), [rid, w.address], 10_000);
  const beaconHas = useAsync(async () => (r ? !!(await drand.beaconRandomness(Number(r.params.lottery_round))) : false), [r?.params.lottery_round, r?.status], 15_000);
  /** Holders who haven't claimed: the launch unfreezes only those who have. Read for the founder, once every milestone is released. */
  const canLaunch = !!r && r.status === 1 && r.founder === w.address && r.milestones.every((m) => m.released);
  const late = useAsync(async () => {
    if (!canLaunch) return null;
    const all = await investors(rid);
    const at = await Promise.all(all.map((who) => position(rid, who)));
    return all.filter((_, i) => at[i]!.saft > 0n && !at[i]!.claimed);
  }, [rid, canLaunch], 20_000);
  const [told, setTold] = useState(0);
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
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** The amount and the salt stay in this browser until now: this is the call that makes them public. */
  const openBid = (mine: SavedTicket) => run("Opening…", () => revealPrivate(w.signer!, rid, w.address!, BigInt(mine.amount), Buffer.from(mine.salt, "hex")));
  const mine = w.address ? ticketFor(rid, w.address) : null;
  // The window to open a private bid is short, so an open page does it by itself, and again after 6 seconds if that fails. The button is there as well.
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || busy || !mine || !w.signer || !r || r.status !== 0 || !pos.data?.commitment || pos.data.private_amount) return;
    if (now < Number(r.params.private_end) || now >= Number(r.params.public_start)) return;
    tried.current = true;
    void openBid(mine).then((ok) => ok || setTimeout(() => { tried.current = false; }, 6000));
  });

  if (raise.loading && !r) return <main className="page"><Skeleton h={260} /></main>;
  if (!r) return <main className="page"><div className="card"><State art="foggy-pond" title="No such raise" body={raise.error ?? undefined}><Link to="/app/launch" className="btn btn-lime">All raises</Link></State></div></main>;

  const p = r.params;
  const t = { privEnd: Number(p.private_end), pubStart: Number(p.public_start), pubEnd: Number(p.public_end), lottery: roundTime(Number(p.lottery_round)) };
  const isFounder = w.address === r.founder;
  const me = pos.data;
  const stage = r.status !== 0 ? 4 : now < t.privEnd ? 0 : now < t.pubStart ? 1 : now < t.pubEnd ? 2 : 3;
  const nextMilestone = r.milestones.findIndex((m) => !m.released);
  const total = raised(r);
  const s = w.signer!;

  const wide = r.status === 2 || r.status === 3;
  const stat = total || r.private_committed + r.public_demand;
  const makeWallet = !w.address && (
    <button className="btn btn-lime btn-huge btn-block" disabled={!!w.creating} onClick={() => void w.create()}>{w.creating ? <Spinner label={w.creating} /> : "Make a wallet"}</button>
  );

  return (
    <main className="page wide raise">
      <div className="page-head">
        <button className="icon-btn" onClick={() => nav(-1)} aria-label="Back"><Icon d={I.back} /></button>
        <a className="chip chip-tall" href={acctUrl(p.saft)} target="_blank" rel="noreferrer">On chain <Icon d={I.ext} size={15} /></a>
      </div>
      <div className="duo act-early">
        <div className="duo-main">
          <Scene name="pads-rising" className="raise-pond">
            <div className="raise-name">
              <div className="coin-chips">
                <span className={`chip ${r.status === 4 ? "chip-pos" : r.status >= 2 ? "chip-neg" : "chip-ink"}`}>{STATUS[r.status]}</span>
                {isSampleRaise(p.name) ? <span className="chip chip-lilac">Sample</span> : p.demo && <span className="chip chip-lilac">Demo</span>}
              </div>
              <h1>{raiseName(p.name)}</h1>
            </div>
            <div className="raise-under">
              <div className="raise-nums">
                <div><b>{usd(stat)}</b><span>USDC {wide ? "refunded" : total ? "raised" : "escrowed"}</span></div>
                <div><b>{usd(p.price, 4)}</b><span>USDC per {saft.data?.code ?? "token"}</span></div>
              </div>
              <RaiseBar r={r} />
            </div>
          </Scene>

          {stage < 4 && (
            <PhaseStrip
              label="Raise schedule"
              now={stage}
              cells={[
                { label: "Private", sub: stage === 0 ? countdown(t.privEnd - now) : undefined },
                { label: "Reveal", sub: stage === 1 ? countdown(t.pubStart - now) : undefined },
                { label: "Public", sub: stage === 2 ? countdown(t.pubEnd - now) : undefined },
                { label: "Lottery" },
                { label: "Milestones" },
              ]}
            />
          )}

          {r.milestones.length > 0 && (
            <section className="card ms">
              <div className="list-head">
                <h2 className="sec-h">Milestones</h2>
                <span className="ms-veto"><Art name="frog-veto" size={40} float={false} /> {p.veto_bps / 100}% can veto</span>
              </div>
              {r.milestones.map((m, i) => {
                const spec = p.milestones[i];
                const ends = Number(m.claimed_at) + Number(p.veto_secs);
                const inWindow = r.status === 1 && m.claimed_at > 0n && !m.released && now < ends;
                const vetoPct = r.saft_total > 0n ? Number((m.veto_weight * 10000n) / r.saft_total) / 100 : 0;
                return (
                  <mm.div key={i} {...reveal(i)} className="ms-row">
                    <div className="ms-line">
                      <Art name={m.released ? "stone-lit" : r.status === 3 && i === nextMilestone ? "stone-cracked" : inWindow ? "frog-count" : "stone-unlit"} size={84} float={false} />
                      <div>
                        <b>{spec.title}</b>
                        <span>{r.status >= 1 ? `${usd((r.escrow * BigInt(spec.bps)) / 10000n)} USDC` : `${spec.bps / 100}%`}</span>
                        {m.evidence && <a href={m.evidence} target="_blank" rel="noreferrer">See the proof <Icon d={I.ext} size={14} /></a>}
                      </div>
                      <span className={`chip ${m.released ? "chip-pos" : inWindow ? "chip-ink" : ""}`}>
                        {m.released ? "Released" : r.status === 3 && i === nextMilestone ? "Vetoed" : m.claimed_at === 0n || r.status === 0 ? "Locked" : inWindow ? countdown(ends - now) : "Ready"}
                      </span>
                    </div>
                    {inWindow && <span className="muted">{vetoPct}% have vetoed. It stops at {p.veto_bps / 100}%.</span>}
                    {r.status === 1 && isFounder && i === nextMilestone && m.claimed_at === 0n && (
                      <div style={{ display: "flex", gap: 8 }}>
                        <input className="input" placeholder="Link to your proof" aria-label="Link to your proof" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
                        <button className="btn btn-lime" disabled={!!busy || !evidence.trim()} onClick={() => run("Claiming milestone…", () => claimMilestone(s, rid, i, evidence.trim()))}>Claim</button>
                      </div>
                    )}
                    {r.status === 1 && inWindow && me && me.saft > 0n && (
                      <button className="btn btn-line" disabled={!!busy} onClick={() => run("Vetoing…", () => veto(s, rid, i))}>Veto with {usd(me.saft)} {saft.data?.code}</button>
                    )}
                    {r.status === 1 && m.claimed_at > 0n && !m.released && !inWindow && w.address && (
                      <button className="btn btn-lime" disabled={!!busy} onClick={() => run("Releasing…", () => release(s, rid, i))}>Release</button>
                    )}
                  </mm.div>
                );
              })}
              {r.status === 1 && isFounder && nextMilestone === -1 && (
                <>
                  {!!late.data?.length && <p className="muted">{late.data.length} {late.data.length === 1 ? "holder hasn't" : "holders haven't"} claimed yet. What they claim after the launch stays frozen, so Zinuk tries to claim for them first.</p>}
                  <button className="btn btn-lime btn-block" disabled={!!busy || !late.data} onClick={() => run("Launching…", async () => {
                    // Anyone may claim for a holder. It is refused for one whose wallet can't hold the token yet.
                    const refused: string[] = [];
                    for (const who of late.data!) await claimRaise(s, rid, who).catch(() => refused.push(who));
                    void late.reload();
                    if (refused.length && refused.length !== told) {
                      setTold(refused.length);
                      throw new Error(`${refused.length} ${refused.length === 1 ? "holder" : "holders"} must claim in person. Wait for them, or press again to launch without them.`);
                    }
                    return launchSaft(s, rid);
                  })}>Launch: unfreeze every holder</button>
                </>
              )}
            </section>
          )}
        </div>
        <div className="duo-side">
          <section className="ink-panel raise-act">
            {stage === 0 && (
              <>
                <Clock art="sealed-letter" label="Private round closes in" time={countdown(t.privEnd - now)} />
                {me?.commitment ? (
                  <div className="mybid"><b>Your bid is sealed</b><span>{mine ? `Zinuk opens it at ${clock(t.privEnd)}. Leaving? Be back by ${clock(t.pubStart)}, or all ${usd(me.private_escrow)} USDC come back.` : "Only the browser that sealed it can open it. If it doesn't, all your USDC comes back."}</span></div>
                ) : w.address ? (
                  <>
                    <label className="field composer"><span>Your bid, USDC</span><input className="input mono" inputMode="decimal" value={privAmt} onChange={(e) => setPrivAmt(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Sealing…", async () => {
                      const amt = toUnits(privAmt);
                      if (amt <= 0n || amt > p.private_cap) throw new Error(`Bid between 0 and ${usd(p.private_cap)} USDC.`);
                      // Everyone escrows the same full private cap, so the deposit says nothing about the bid; the rest comes back at claim.
                      const lots = (p.private_cap + p.private_lot - 1n) / p.private_lot;
                      const sealed = sealTicket(w.address!, amt);
                      saveTicket({ id: rid, investor: w.address!, amount: amt.toString(), salt: Buffer.from(sealed.salt).toString("hex") });
                      return commitPrivate(s, rid, sealed.commitment, lots * p.private_lot);
                    })}>{busy ? <Spinner label={busy} /> : "Seal a private bid"}</button>
                    <p className="opening-small">Locks {usd(p.private_cap)} USDC. Be here between {clock(t.privEnd)} and {clock(t.pubStart)} so it can open, or all of it comes back after {clock(t.lottery)}.</p>
                  </>
                ) : null}
              </>
            )}
            {stage === 1 && (
              <>
                <Clock art="bud-bloom" label="Public sale starts in" time={countdown(t.pubStart - now)} />
                {me?.commitment && !me.private_amount && mine ? (
                  <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => void openBid(mine)}>{busy ? <Spinner label={busy} /> : "Open my private bid"}</button>
                ) : me?.private_amount ? (
                  <div className="mybid"><b>{usd(me.private_amount)} USDC</b><span>Your bid is open</span></div>
                ) : me?.commitment ? (
                  <div className="mybid"><b>Your bid is still sealed</b><span>Only the browser that sealed it can open it, until {clock(t.pubStart)}.</span></div>
                ) : null}
              </>
            )}
            {stage === 2 && (
              <>
                <Clock art="frog-count" label="Closes in" time={countdown(t.pubEnd - now)} />
                {me?.commitment && !me.private_amount && <div className="mybid"><b>Your sealed bid never opened</b><span>All {usd(me.private_escrow)} USDC come back after {clock(t.lottery)}.</span></div>}
                {me && me.tickets > 0 ? (
                  <div className="mybid"><b>{me.tickets} ticket{me.tickets === 1 ? "" : "s"} in</b><span>{usd(me.public_paid)} USDC locked</span></div>
                ) : w.address ? (
                  <>
                    <label className="field composer"><span className="qty">Tickets <b>{tickets}</b></span><Slider max={p.max_tickets} value={tickets} onChange={setTickets} label="Tickets" /></label>
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Entering…", () => enterSale(s, rid, tickets))}>{busy ? <Spinner label={busy} /> : `Enter with ${usd(p.ticket_size * BigInt(tickets))} USDC`}</button>
                    <p className="opening-small">Oversold? A lottery picks, rest refunded.</p>
                  </>
                ) : null}
              </>
            )}
            {stage === 3 && (
              <>
                <Clock art="seed-jar" label="Lottery" time={now < t.lottery ? countdown(t.lottery - now) : "Ready"} />
                {now >= t.lottery && w.address && (
                  beaconHas.data ? (
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Drawing…", () => draw(s, rid))}>{busy ? <Spinner label={busy} /> : "Draw the lottery"}</button>
                  ) : (
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Submitting the drand round…", () => drand.submitRound(s, Number(p.lottery_round)))}>{busy ? <Spinner label={busy} /> : "Bring in the drand round"}</button>
                  )
                )}
              </>
            )}
            {stage === 4 && (
              <>
                <div className="raise-end">
                  <Art name={r.status === 4 ? "launch-pad" : r.status === 3 ? "frog-veto" : r.status === 2 ? "frog-sorry" : "wallet"} size={240} />
                  <h2>{r.status === 1 ? `${usd(r.escrow - r.released)} USDC still locked` : r.status === 2 ? "Missed its minimum" : r.status === 3 ? "Holders said no" : "Trading on Stellar"}</h2>
                  {wide && <p>Everyone gets USDC back, plus a bonus.</p>}
                </div>
                {me && !me.claimed && (me.accepted > 0n || me.private_escrow > 0n || me.public_paid > 0n) && (
                  <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Claiming…", async () => {
                    // Without a trustline the tokens can't arrive, so the name is read here if the page doesn't have it yet.
                    if (me.saft > 0n) {
                      const token = saft.data ?? (await saftName(p.saft));
                      await ensureTrustline(w.keypair!, new Asset(token.code, token.issuer));
                    }
                    return claimRaise(s, rid, w.address!);
                  })}>{busy ? <Spinner label={busy} /> : me.saft > 0n ? "Claim my tokens" : "Claim my refund"}</button>
                )}
                {r.status === 4 && me && !me.claimed && me.saft > 0n && <p className="opening-small">The launch came first, so these tokens stay frozen.</p>}
                {r.status === 3 && me && !me.vetoed_refund && me.saft > 0n && (
                  <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Refunding…", () => refundVetoed(s, rid))}>{busy ? <Spinner label={busy} /> : "Take my share back"}</button>
                )}
              </>
            )}
            {r.status === 0 && makeWallet}
            <ErrorBox error={err ?? w.error ?? null} />
            <Tx hash={tx} />
          </section>

          {me && (me.tickets > 0 || me.commitment || me.saft > 0n) && (
            <section className="card" style={{ display: "grid", gap: 8 }}>
              <h2 className="sec-h">You</h2>
              <div className="stat-row">
                <div><b>{usd(me.accepted)}</b><span>USDC filled</span></div>
                <div><b>{usd(me.saft)}</b><span>{saft.data?.code ?? "tokens"}</span></div>
                <div><b>{me.claimed ? "Yes" : "No"}</b><span>claimed</span></div>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

function Clock({ art, label, time }: { art: ArtName; label: string; time: string }) {
  return (
    <div className="opening-top">
      <div>
        <span className="opening-lead">{label}</span>
        <div className="countdown mono">{time}</div>
      </div>
      <Art name={art} size={96} />
    </div>
  );
}
