import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { roundTime } from "@juno/sdk";

import { Object3D } from "../../components/art3d";
import { Button, Placeholder, Progress, Skeleton } from "../../components/kit";
import { BigFigure, BodyText, Card, CardTitle, Chips, Field, InkPanel, Kicker, Notice, SenderStatus, SubScreen, Tiles, useSender } from "../../components/Money";
import { explorer, shortAddress } from "../../lib/chain";
import {
  buildClaimRaise,
  buildDraw,
  buildEnterSale,
  buildLaunchSaft,
  buildMilestone,
  buildPrivateBid,
  buildRefundVetoed,
  buildRelease,
  buildRevealBid,
  buildSubmitRound,
  buildVeto,
  loadRaise,
  RAISE_LABEL,
  raised,
  raiseStage,
  savedTicket,
  usdcOf,
} from "../../lib/extras";
import type { TxStep } from "../../lib/api";
import { useApi } from "../../lib/useApi";
import { useWallet } from "../../lib/wallet";
import { theme } from "../../theme";
import { Enter } from "../../components/Motion";

/**
 * One raise, run end to end from the app: seal a private bid, open it, buy
 * public tickets, bring the drand round on chain, draw, claim the SAFT (or a
 * refund), and for the founder claim milestones; holders veto or release
 * them. Every figure is read from `contracts/raise`; every button is one
 * approvable transaction (from apps/web Raise.tsx, redrawn in the app's own
 * cards).
 */
const STAGES = ["Private", "Reveal", "Public", "Lottery", "Settled"] as const;

/**
 * The launchpad checks its windows against the ledger's close time, which
 * trails the wall clock by up to a ledger (about 5 s) plus the time to get
 * into one. The page runs this far behind, so a button only shows once the
 * chain will accept it; an earlier tap was refused with "That step isn't
 * open right now".
 */
const LEDGER_LAG_SECS = 8;
const chainNow = () => Math.floor(Date.now() / 1000) - LEDGER_LAG_SECS;

function useNow(): number {
  const [now, setNow] = useState(chainNow);
  useEffect(() => {
    const id = setInterval(() => setNow(chainNow()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const clock = (secs: number) => {
  const t = Math.max(0, Math.floor(secs));
  const m = Math.floor(t / 60);
  return `${m}:${String(t % 60).padStart(2, "0")}`;
};

export default function RaiseScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = Number(raw);
  const wallet = useWallet();
  const now = useNow();
  const detail = useApi(() => (Number.isInteger(id) && id > 0 ? loadRaise(id, wallet.address) : Promise.resolve(null)), [id, wallet.address], { pollMs: 8000 });
  const ticket = useApi(async () => (wallet.address ? savedTicket(id, wallet.address) : null), [id, wallet.address, detail.data?.me?.commitment ? 1 : 0]);
  const sender = useSender();
  const [privAmt, setPrivAmt] = useState("2");
  const [tickets, setTickets] = useState("1");
  const [evidence, setEvidence] = useState("");
  /** A milestone this device just claimed, until the chain read shows it. */
  const [claimedHere, setClaimedHere] = useState<number | null>(null);

  const d = detail.data;
  if (!d) {
    return (
      <SubScreen title="Raise">
        {detail.loading ? <Skeleton h={260} /> : <Card><Placeholder art="warning" title="No such raise" detail={detail.error ?? "There is no raise with that number on the launchpad."} /></Card>}
      </SubScreen>
    );
  }

  const r = d.raise;
  const p = r.params;
  const me = d.me;
  const stage = raiseStage(r, now);
  const total = raised(r);
  const lottery = roundTime(Number(p.lottery_round));
  const isFounder = wallet.address === r.founder;
  const nextMilestone = r.milestones.findIndex((m) => !m.released);
  const cap = usdcOf(p.hard_cap);
  const shown = usdcOf(total || r.private_committed + r.public_demand);
  const send = (label: string, build: () => TxStep[], after?: () => void) =>
    void sender.run(label, build, () => {
      after?.();
      detail.refresh();
      ticket.refresh();
      // The RPC can answer from the ledger before the one that took the
      // transaction; read again once the next ledger has closed.
      setTimeout(() => detail.refresh(), 6000);
    });

  return (
    <SubScreen title={p.name} refreshing={detail.refreshing} onRefresh={detail.refresh}>
      <Card>
        <View style={s.top}>
          {Platform.OS === "web" ? <Object3D art="vault" alt="" size={64} eager /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <CardTitle>{p.name}</CardTitle>
            <Text style={s.meta}>
              by {shortAddress(r.founder)} · raise #{r.id}
            </Text>
          </View>
          <View style={[s.status, r.status === 4 ? s.statusPos : r.status >= 2 ? s.statusNeg : r.status === 1 ? s.statusLime : null]}>
            <Text style={[s.statusText, r.status === 0 ? { color: theme.colors.lime } : null]}>{RAISE_LABEL[r.status]}</Text>
          </View>
        </View>
        {p.demo ? <Notice tone="setup">Demo timings: windows are minutes and the holder veto window is {Number(p.veto_secs)} seconds. A production raise uses 72 hours.</Notice> : null}
        <Progress pct={cap > 0 ? Math.min(100, (shown / cap) * 100) : 0} />
        <Tiles
          items={[
            { label: r.status === 2 || r.status === 3 ? "refunded · USDC" : total ? "raised · USDC" : "escrowed · USDC", value: shown.toFixed(2), on: total > 0n },
            { label: "min–max", value: `${usdcOf(p.soft_cap)}–${usdcOf(p.hard_cap)}` },
            { label: "USDC per SAFT", value: String(usdcOf(p.price)) },
          ]}
        />
        {!total && r.status === 0 ? (
          <BodyText>
            The escrow total is public. Every private bid escrows the same {usdcOf(p.private_cap)} USDC, so what each bidder asked for stays hidden until the private round closes; public tickets have their size from the start.
          </BodyText>
        ) : null}
        {d.saft ? (
          <Pressable onPress={() => void Linking.openURL(explorer("address", p.saft))} accessibilityRole="link">
            <Text style={s.link}>
              SAFT {d.saft.code} · {r.status === 4 ? "unfrozen, trades on the DEX" : "frozen until launch"} ↗
            </Text>
          </Pressable>
        ) : null}
      </Card>

      <View style={s.strip} accessibilityLabel={`Stage: ${STAGES[stage]}`}>
        {STAGES.map((label, i) => (
          <View key={label} style={[s.stripCell, i === stage ? s.stripOn : i < stage ? s.stripDone : null]}>
            <Text style={[s.stripText, i === stage ? { color: theme.colors.lime } : null]}>{label}</Text>
            <Text style={[s.stripSub, i === stage ? { color: theme.colors.onInk } : null]}>
              {i === 0 && stage === 0 ? clock(Number(p.private_end) - now) : i === 1 && stage === 1 ? clock(Number(p.public_start) - now) : i === 2 && stage === 2 ? clock(Number(p.public_end) - now) : i === 3 ? "drand" : i === 4 ? (p.demo ? "demo veto" : "72h veto") : "—"}
            </Text>
          </View>
        ))}
      </View>

      <InkPanel>
        {/* Each stage of the raise arrives as its own step. */}
        <Enter key={`stage-${stage}`} style={{ gap: 12 }}>
        {stage === 0 ? (
          <>
            <Kicker night>Private round closes in</Kicker>
            <BigFigure night>{clock(Number(p.private_end) - now)}</BigFigure>
            <BodyText night>Private bids are hashes until close, so nobody can size theirs against anyone else&apos;s. Allowlisted addresses only. Every bid escrows the same {usdcOf(p.private_cap)} USDC, so the deposit gives nothing away; what isn&apos;t filled comes back.</BodyText>
            {me?.commitment ? (
              <BodyText night strong>Your private bid is sealed · {usdcOf(me.private_escrow)} USDC escrowed. Open it after close, from this device.</BodyText>
            ) : (
              <>
                <Field label="Private bid · USDC" value={privAmt} onChange={setPrivAmt} numeric testID="private-amount" />
                <Button label="Seal a private bid" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Sealing", () => [buildPrivateBid(r, wallet.address!, privAmt)])} />
              </>
            )}
          </>
        ) : stage === 1 ? (
          <>
            <Kicker night>Private bids open · public sale starts in</Kicker>
            <BigFigure night>{clock(Number(p.public_start) - now)}</BigFigure>
            {me?.commitment && !me.private_amount && ticket.data ? (
              <Button label="Open my private bid" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Opening", () => [buildRevealBid(r, wallet.address!, ticket.data!)])} />
            ) : (
              <BodyText night>{me?.private_amount ? `Your private bid is open: ${usdcOf(me.private_amount)} USDC.` : me?.commitment ? "This device does not hold your bid's salt, so it cannot open it." : "Private bidders are opening their bids now."}</BodyText>
            )}
          </>
        ) : stage === 2 ? (
          <>
            <Kicker night>Public sale closes in</Kicker>
            <BigFigure night>{clock(Number(p.public_end) - now)}</BigFigure>
            <BodyText night>Tickets of {usdcOf(p.ticket_size)} USDC, up to {p.max_tickets} each. If more is asked than is left, drand round {String(p.lottery_round)} shuffles who gets filled.</BodyText>
            {me && me.tickets > 0 ? (
              <BodyText night strong>
                {me.tickets} ticket{me.tickets === 1 ? "" : "s"} in · {usdcOf(me.public_paid)} USDC escrowed
              </BodyText>
            ) : (
              <>
                <Chips items={Array.from({ length: p.max_tickets }, (_, i) => String(i + 1))} value={tickets} onPick={setTickets} label={(v) => `${v} × ${usdcOf(p.ticket_size)}`} />
                <Button label={`Enter with ${(usdcOf(p.ticket_size) * Number(tickets)).toFixed(2)} USDC`} variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Entering", () => [buildEnterSale(r, Number(tickets))])} />
              </>
            )}
          </>
        ) : stage === 3 ? (
          <>
            <Kicker night>Lottery · drand quicknet round {String(p.lottery_round)}</Kicker>
            <BigFigure night>{now < lottery ? clock(lottery - now) : d.beaconReady ? "Ready" : "Published"}</BigFigure>
            <BodyText night>The round&apos;s BLS signature is checked on chain by the beacon contract, then its randomness orders the tickets. Anyone can do both.</BodyText>
            {now >= lottery ? (
              d.beaconReady ? (
                <Button label="Draw the lottery" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Drawing", () => [buildDraw(r)])} />
              ) : (
                <Button label="Bring the drand round on chain" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Submitting", () => [buildSubmitRound(r)])} />
              )
            ) : null}
          </>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <Kicker night>{RAISE_LABEL[r.status]}</Kicker>
              {r.status === 1 ? <Object3D art="milestoneUnlock" alt="" size={64} float /> : r.status === 2 || r.status === 3 ? <Object3D art="refundCoin" alt="" size={64} float /> : null}
            </View>
            <BodyText night>
              {r.status === 1
                ? `Raised ${usdcOf(total).toFixed(2)} USDC. ${usdcOf(r.escrow - r.released).toFixed(2)} is still locked, released milestone by milestone.`
                : r.status === 2
                  ? "The minimum wasn't reached. Everyone gets their USDC back plus a share of the founder's refund bonus."
                  : r.status === 3
                    ? "Holders vetoed a milestone. The locked USDC goes back to holders, pro rata, plus the bonus."
                    : "Launched: every SAFT holder was unfrozen in one call. It trades on Stellar's DEX now."}
            </BodyText>
            {me && !me.claimed && (me.accepted > 0n || me.private_escrow > 0n || me.public_paid > 0n) ? (
              <Button label={r.status === 1 ? "Claim my SAFT and any refund" : "Claim my refund"} variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Claiming", () => [buildClaimRaise(r, wallet.address!, d.saft)])} />
            ) : null}
            {r.status === 3 && me && !me.vetoed_refund && me.saft > 0n ? (
              <Button label="Take my share back" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Refunding", () => [buildRefundVetoed(r)])} />
            ) : null}
          </>
        )}
        <SenderStatus sender={sender} night />
        </Enter>
      </InkPanel>

      {r.status >= 1 && r.milestones.length > 0 ? (
        <Card>
          <Kicker>Milestones</Kicker>
          <BodyText>Holders with {p.veto_bps / 100}% of the SAFT can stop any release.</BodyText>
          {r.milestones.map((m, i) => {
            const spec = p.milestones[i]!;
            const ends = Number(m.claimed_at) + Number(p.veto_secs);
            const inWindow = m.claimed_at > 0n && !m.released && now < ends;
            const vetoPct = r.saft_total > 0n ? Number((m.veto_weight * 10000n) / r.saft_total) / 100 : 0;
            return (
              <View key={i} style={s.milestone}>
                <View style={s.milestoneTop}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
                    <Object3D art={m.released ? "milestoneUnlock" : inWindow ? "hourglass" : "milestoneFlag"} alt="" size={32} />
                    <Text style={[s.milestoneTitle, { flexShrink: 1 }]}>
                      {i + 1}. {spec.title}
                    </Text>
                  </View>
                  <Text style={s.milestoneFig}>
                    {spec.bps / 100}% · {usdcOf((r.escrow * BigInt(spec.bps)) / 10000n).toFixed(2)} USDC
                  </Text>
                </View>
                <BodyText>
                  {m.released ? "Released to the founder" : m.claimed_at === 0n ? (claimedHere === i ? "Claimed · reading the veto window back from testnet…" : "Not claimed yet") : inWindow ? `Veto window: ${clock(ends - now)} left · ${vetoPct}% of SAFT has vetoed (stops at ${p.veto_bps / 100}%)` : "Window over: anyone can release it"}
                </BodyText>
                {m.evidence ? (
                  <Pressable onPress={() => void Linking.openURL(m.evidence)} accessibilityRole="link">
                    <Text style={s.link}>Founder&apos;s evidence ↗</Text>
                  </Pressable>
                ) : null}
                {r.status === 1 && isFounder && i === nextMilestone && m.claimed_at === 0n && claimedHere !== i ? (
                  <>
                    <Field label="Link to evidence" value={evidence} onChange={setEvidence} placeholder="https://…" testID="milestone-evidence" />
                    <Button label="Claim this milestone" variant="ink" loading={!!sender.busy} disabled={!!sender.busy || !/^https?:\/\/\S+$/.test(evidence.trim())} onPress={() => send("Claiming milestone", () => [buildMilestone(r, i, evidence.trim())], () => setClaimedHere(i))} />
                  </>
                ) : null}
                {r.status === 1 && inWindow && me && me.saft > 0n ? (
                  <Button label={`Veto with my ${usdcOf(me.saft)} SAFT`} variant="quiet" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Vetoing", () => [buildVeto(r, i)])} />
                ) : null}
                {r.status === 1 && m.claimed_at > 0n && !m.released && !inWindow && wallet.address ? (
                  <Button label="Release" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Releasing", () => [buildRelease(r, i)])} />
                ) : null}
              </View>
            );
          })}
          {r.status === 1 && isFounder && nextMilestone === -1 ? (
            <Button label="Launch: unfreeze every holder" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Launching", () => [buildLaunchSaft(r)])} />
          ) : null}
        </Card>
      ) : null}

      {me && (me.tickets > 0 || me.commitment || me.saft > 0n) ? (
        <Card>
          <Kicker>You</Kicker>
          <Tiles
            items={[
              { label: "USDC filled", value: usdcOf(me.accepted).toFixed(2), on: me.accepted > 0n },
              { label: "SAFT", value: usdcOf(me.saft).toFixed(2) },
              { label: "claimed", value: me.claimed ? "yes" : "no" },
            ]}
          />
        </Card>
      ) : null}
    </SubScreen>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  meta: { color: theme.colors.muted, fontSize: theme.type.caption.size, fontWeight: "600", marginTop: 2 },
  status: { backgroundColor: theme.colors.ink, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  statusPos: { backgroundColor: theme.colors.posSoft },
  statusNeg: { backgroundColor: theme.colors.negSoft },
  statusLime: { backgroundColor: theme.colors.lime },
  statusText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "800" },
  link: { color: theme.colors.focus, fontSize: theme.type.label.size, fontWeight: "700" },
  strip: { flexDirection: "row", gap: 4 },
  stripCell: { flex: 1, minWidth: 0, backgroundColor: theme.colors.surface, borderRadius: theme.radius.md, paddingVertical: 8, paddingHorizontal: 4, alignItems: "center", gap: 2 },
  stripOn: { backgroundColor: theme.colors.ink },
  stripDone: { backgroundColor: theme.colors.limeSoft },
  stripText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "800" },
  stripSub: { color: theme.colors.muted, fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  milestone: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12, gap: 8 },
  milestoneTop: { flexDirection: "row", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
  milestoneTitle: { color: theme.colors.text, fontSize: theme.type.body.size, fontWeight: "700" },
  milestoneFig: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
