import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Asset } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import {
  cancelRaise, checkRaise, claimMilestone, claimRaise, commitPrivate, draw, drand, enterSale, ensureTrustline, getRaise, IDLE_SECS, LAST_CALL_SECS, LAUNCH_GRACE_SECS, launchSaft, MAX_INVESTORS, NO_DRAW_SECS, payFounder, position,
  refundVetoed, release, revealPrivate, roundTime, sealTicket, sureOfRaise, toUnits, usdcAsset, veto,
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

export default function Raise() {
  const { id = "0" } = useParams();
  const rid = Number(id);
  const nav = useNavigate();
  const w = useWallet();
  // The contract goes by the last closed ledger's time, a few seconds behind this clock.
  const now = useNow() - 8;
  const raise = useAsync(() => getRaise(rid), [rid], 10_000);
  const r = raise.data;
  const check = useAsync(async () => (r ? checkRaise(r) : null), [r?.params.saft], 30_000);
  const token = check.data?.token;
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
  // Whoever has a place keeps it. When all are taken, the raise takes nobody new.
  const full = r.investors >= MAX_INVESTORS;
  const stage = r.status !== 0 ? 4 : now < t.privEnd ? 0 : now < t.pubStart ? 1 : now < t.pubEnd ? 2 : 3;
  const nextMilestone = r.milestones.findIndex((m) => !m.released);
  const total = raised(r);
  const s = w.signer!;
  /** What Zinuk's own check found: such a raise isn't in the list, and nobody can put money in from here. */
  const problems = check.data?.problems ?? [];
  const lastWindow = Number(r.milestones.at(-1)?.claimed_at ?? 0) + Number(p.veto_secs);
  const canLaunch = r.status === 1 && nextMilestone === -1 && (isFounder || (!!w.address && now >= lastWindow + LAUNCH_GRACE_SECS));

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
                <div><b>{usd(p.price, 4)}</b><span>USDC per {token?.code ?? "token"}</span></div>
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
                // The founder has stopped: 90 days without this milestone.
                const stalled = r.status === 1 && i === nextMilestone && m.claimed_at === 0n && now >= Number(r.idle_since) + IDLE_SECS;
                const vetoPct = r.saft_total > 0n ? Number((m.veto_weight * 10000n) / r.saft_total) / 100 : 0;
                return (
                  <mm.div key={i} {...reveal(i)} className="ms-row">
                    <div className="ms-line">
                      <Art name={m.released ? "stone-lit" : r.status === 3 && i === nextMilestone ? "stone-cracked" : inWindow ? "frog-count" : "stone-unlit"} size={84} float={false} />
                      <div>
                        <b>{spec.title}</b>
                        <span>{r.status >= 1 ? `${usd((r.escrow * BigInt(spec.bps)) / 10000n)} USDC` : `${spec.bps / 100}%`}</span>
                        {/^https?:\/\//i.test(m.evidence) && <a href={m.evidence} target="_blank" rel="noreferrer">See the proof <Icon d={I.ext} size={14} /></a>}
                      </div>
                      <span className={`chip ${m.released ? "chip-pos" : inWindow ? "chip-ink" : ""}`}>
                        {m.released ? "Released" : r.status === 3 && i === nextMilestone ? "Vetoed" : m.claimed_at === 0n || r.status === 0 ? "Locked" : inWindow ? countdown(ends - now) : "Ready"}
                      </span>
                    </div>
                    {(inWindow || stalled) && <span className="muted">{stalled && now >= Number(r.idle_since) + LAST_CALL_SECS ? "No news in 360 days. One vote stops it now." : `${stalled ? "No news in 90 days. " : ""}${vetoPct}% have vetoed. It stops at ${p.veto_bps / 100}%.`}</span>}
                    {r.status === 1 && isFounder && i === nextMilestone && m.claimed_at === 0n && (
                      <div style={{ display: "flex", gap: 8 }}>
                        <input className="input" placeholder="Link to your proof" aria-label="Link to your proof" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
                        <button className="btn btn-lime" disabled={!!busy || !evidence.trim()} onClick={() => run("Claiming milestone…", () => claimMilestone(s, rid, i, evidence.trim()))}>Claim</button>
                      </div>
                    )}
                    {(inWindow || stalled) && me && me.saft > 0n && (
                      <button className="btn btn-line" disabled={!!busy} onClick={() => run("Vetoing…", () => veto(s, rid, i))}>Veto with {usd(me.saft)} {token?.code}</button>
                    )}
                    {r.status === 1 && m.claimed_at > 0n && !m.released && !inWindow && w.address && (
                      <button className="btn btn-lime" disabled={!!busy} onClick={() => run("Releasing…", () => release(s, rid, i))}>Release</button>
                    )}
                  </mm.div>
                );
              })}
              {r.owed > 0n && isFounder && <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Paying…", async () => { await ensureTrustline(w.keypair!, usdcAsset()); return payFounder(s, rid); })}>{busy ? <Spinner label={busy} /> : `Collect ${usd(r.owed)} USDC`}</button>}
              {canLaunch && <button className="btn btn-lime btn-block" disabled={!!busy} onClick={() => run("Launching…", () => launchSaft(s, rid))}>{busy ? <Spinner label={busy} /> : "Launch: unfreeze every holder"}</button>}
            </section>
          )}
        </div>
        <div className="duo-side">
          <section className="ink-panel raise-act">
            {problems.length > 0 && (
              <div className="mybid"><b>Zinuk doesn't list this raise</b>{problems.map((x) => <span key={x}>{x}</span>)}</div>
            )}
            {stage === 0 && (
              <>
                <Clock art="sealed-letter" label="Private round closes in" time={countdown(t.privEnd - now)} />
                {me?.commitment ? (
                  <div className="mybid"><b>Your bid is sealed</b><span>{mine ? `Zinuk opens it at ${clock(t.privEnd)}. Leaving? Be back by ${clock(t.pubStart)}, or all ${usd(me.private_escrow)} USDC come back.` : "Only the browser that sealed it can open it. If it doesn't, all your USDC comes back."}</span></div>
                ) : full ? <Full /> : w.address && check.data && !problems.length ? (
                  <>
                    <Places n={r.investors} />
                    <label className="field composer"><span>Your bid, USDC</span><input className="input mono" inputMode="decimal" value={privAmt} onChange={(e) => setPrivAmt(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Sealing…", async () => {
                      const amt = toUnits(privAmt);
                      if (amt <= 0n || amt > p.private_cap) throw new Error(`Bid between 0 and ${usd(p.private_cap)} USDC.`);
                      // Everyone escrows the same full private cap, so the deposit says nothing about the bid; the rest comes back at claim.
                      const lots = (p.private_cap + p.private_lot - 1n) / p.private_lot;
                      const sealed = sealTicket(w.address!, amt);
                      await sureOfRaise(rid);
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
                ) : full && !me ? <Full /> : w.address && check.data && !problems.length ? (
                  <>
                    {!me && <Places n={r.investors} />}
                    <label className="field composer"><span className="qty">Tickets <b>{tickets}</b></span><Slider max={p.max_tickets} value={tickets} onChange={setTickets} label="Tickets" /></label>
                    <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Entering…", async () => (await sureOfRaise(rid), enterSale(s, rid, tickets)))}>{busy ? <Spinner label={busy} /> : `Enter with ${usd(p.ticket_size * BigInt(tickets))} USDC`}</button>
                    <p className="opening-small">Oversold? A lottery picks, rest refunded.</p>
                  </>
                ) : null}
              </>
            )}
            {stage === 3 && (
              <>
                <Clock art="seed-jar" label="Lottery" time={now < t.lottery ? countdown(t.lottery - now) : "Ready"} />
                {now >= t.lottery + NO_DRAW_SECS && !beaconHas.data && w.address && (
                  <button className="btn btn-line btn-huge btn-block" disabled={!!busy} onClick={() => run("Calling it off…", () => cancelRaise(s, rid))}>Call it off: everyone gets USDC back</button>
                )}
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
                  {r.status === 2 && <p>{total > 0n ? "Everyone gets USDC back. Open bids and tickets share the bonus." : "Everyone gets USDC back."}</p>}
                  {r.status === 3 && <p>Everyone gets USDC back, plus a bonus.</p>}
                </div>
                {me?.refunded && !me.claimed && (
                  <div className="mybid"><b>Your USDC is back</b><span>{problems.length ? "The founder changed the token, so yours may only come after the launch." : "Your tokens aren't here yet. Collect them below."}</span></div>
                )}
                {me && !me.claimed && (me.accepted > 0n || me.private_escrow > 0n || me.public_paid > 0n) && (
                  <button className="btn btn-lime btn-huge btn-block" disabled={!!busy} onClick={() => run("Claiming…", async () => {
                    // Without a trustline the tokens can't arrive. That never holds up the USDC: if this fails, the claim still pays it back.
                    if (me.saft > 0n) {
                      const add = async () => {
                        const its = token ?? (await checkRaise(r)).token;
                        if (its) await ensureTrustline(w.keypair!, new Asset(its.code, its.issuer));
                      };
                      await add().catch((e) => { if (me.refunded) throw e; });
                    }
                    return claimRaise(s, rid, w.address!);
                  })}>{busy ? <Spinner label={busy} /> : me.saft === 0n ? "Claim my refund" : me.refunded ? "Collect my tokens" : "Claim my tokens"}</button>
                )}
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
                <div><b>{usd(r.status === 2 ? 0n : me.accepted)}</b><span>USDC filled</span></div>
                <div><b>{usd(me.saft)}</b><span>{token?.code ?? "tokens"}</span></div>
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

/** One transaction unfreezes every holder at launch, so a raise has a fixed number of places. */
const Places = ({ n }: { n: number }) => <p className="opening-small"><b>{n} of {MAX_INVESTORS}</b> places taken</p>;
const Full = () => <div className="mybid"><b>All {MAX_INVESTORS} places are taken</b><span>This raise takes no more investors.</span></div>;
