import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { roundTime } from "@zinuk/sdk";

import { Object3D } from "../../components/art3d";
import { Button, Placeholder, Progress, Skeleton } from "../../components/kit";
import { BigFigure, BodyText, Card, CardTitle, Chips, Field, InkPanel, Kicker, Notice, SampleChip, SenderStatus, SubScreen, Tiles, useSender } from "../../components/Money";
import { explorer } from "../../lib/chain";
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
  isSampleRaise,
  loadRaise,
  raiseName,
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
const figure = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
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

/** "29 d 13 h" for days, "5 h 12 m" for hours, "4:05" under an hour. `brief` keeps the first part. */
const clock = (secs: number, brief?: boolean) => {
  const t = Math.max(0, Math.floor(secs));
  const m = Math.floor(t / 60);
  const h = Math.floor(m / 60);
  if (h >= 24) return brief ? `${Math.floor(h / 24)} d` : `${Math.floor(h / 24)} d ${h % 24} h`;
  if (h >= 1) return brief ? `${h} h` : `${h} h ${m % 60} m`;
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
        {detail.loading ? <Skeleton h={260} /> : <Card><Placeholder art="warning" title="No such raise" detail={detail.error ?? undefined} /></Card>}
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
    <SubScreen title={`Raise ${r.id}`} refreshing={detail.refreshing} onRefresh={detail.refresh}>
      <Card>
        <View style={s.top}>
          {Platform.OS === "web" ? <Object3D art="rocketRest" alt="" size={84} eager /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <CardTitle>{raiseName(p.name)}</CardTitle>
            <Text style={s.meta}>
              {r.investors} {r.investors === 1 ? "backer" : "backers"}
            </Text>
            {isSampleRaise(p.name) ? <View style={{ marginTop: 8 }}><SampleChip /></View> : null}
          </View>
          <View style={[s.status, r.status === 4 ? s.statusPos : r.status >= 2 ? s.statusNeg : r.status === 1 ? s.statusLime : null]}>
            <Text style={[s.statusText, r.status === 0 ? { color: theme.colors.accentText } : null]}>{RAISE_LABEL[r.status]}</Text>
          </View>
        </View>
        {p.demo ? <Notice tone="setup">Test timings: minutes.</Notice> : null}
        <Progress pct={cap > 0 ? Math.min(100, (shown / cap) * 100) : 0} />
        <Tiles
          items={[
            { label: r.status === 2 || r.status === 3 ? "Refunded" : total ? "Raised" : "In", value: `${figure(shown)} USDC`, on: total > 0n },
            { label: "Target", value: `${usdcOf(p.soft_cap)}–${usdcOf(p.hard_cap)}` },
            { label: "Price", value: String(usdcOf(p.price)) },
          ]}
        />
        {d.saft ? (
          <Pressable onPress={() => void Linking.openURL(explorer("address", p.saft))} accessibilityRole="link">
            <Text style={s.link}>
              On chain ↗
            </Text>
          </Pressable>
        ) : null}
      </Card>

      <View style={s.strip} accessibilityLabel={`Stage: ${STAGES[stage]}`}>
        {STAGES.map((label, i) => (
          <View key={label} style={[s.stripCell, i === stage ? s.stripOn : i < stage ? s.stripDone : null]}>
            <Text style={[s.stripText, i === stage ? { color: theme.colors.accentText } : null]}>{label}</Text>
            <Text style={[s.stripSub, i === stage ? { color: theme.colors.onInk } : null]}>
              {i === 0 && stage === 0 ? clock(Number(p.private_end) - now, true) : i === 1 && stage === 1 ? clock(Number(p.public_start) - now, true) : i === 2 && stage === 2 ? clock(Number(p.public_end) - now, true) : " "}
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
            <BodyText night>Holds {usdcOf(p.private_cap)} USDC. What isn&apos;t filled comes back.</BodyText>
            {me?.commitment ? (
              <BodyText night strong>Sealed. Come back to open it.</BodyText>
            ) : d.problems.length ? null : (
              <>
                <Field label="Private bid · USDC" value={privAmt} onChange={setPrivAmt} numeric testID="private-amount" />
                <Button label="Seal a private bid" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Sealing", () => [buildPrivateBid(r, wallet.address!, privAmt)])} />
              </>
            )}
          </>
        ) : stage === 1 ? (
          <>
            <Kicker night>Public sale starts in</Kicker>
            <BigFigure night>{clock(Number(p.public_start) - now)}</BigFigure>
            {me?.commitment && !me.private_amount && ticket.data ? (
              <Button label="Open my private bid" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Opening", () => [buildRevealBid(r, wallet.address!, ticket.data!)])} />
            ) : (
              <BodyText night>{me?.private_amount ? `Your private bid is open: ${usdcOf(me.private_amount)} USDC.` : me?.commitment ? "Open it on the device you bid from." : "Bidders are opening their bids."}</BodyText>
            )}
          </>
        ) : stage === 2 ? (
          <>
            <Kicker night>Closes in</Kicker>
            <BigFigure night>{clock(Number(p.public_end) - now)}</BigFigure>
            <BodyText night>Oversold? A lottery picks.</BodyText>
            {me && me.tickets > 0 ? (
              <BodyText night strong>
                {me.tickets} {me.tickets === 1 ? "ticket" : "tickets"} in, {usdcOf(me.public_paid)} USDC held
              </BodyText>
            ) : d.problems.length ? null : (
              <>
                <Kicker night>Tickets</Kicker>
                <Chips night items={Array.from({ length: p.max_tickets }, (_, i) => String(i + 1))} value={tickets} onPick={setTickets} />
                <Button label={`Enter with ${(usdcOf(p.ticket_size) * Number(tickets)).toFixed(2)} USDC`} variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Entering", () => [buildEnterSale(r, Number(tickets))])} />
              </>
            )}
          </>
        ) : stage === 3 ? (
          <>
            <Kicker night>Lottery</Kicker>
            <BigFigure night>{now < lottery ? clock(lottery - now) : d.beaconReady ? "Ready" : "Published"}</BigFigure>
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
              {r.status === 4 ? <BigFigure night>Launched</BigFigure> : <Kicker night>{RAISE_LABEL[r.status]}</Kicker>}
              {r.status === 4 ? <Object3D art="partyPopper" alt="" size={96} /> : r.status === 1 ? <Object3D art="milestoneUnlock" alt="" size={96} /> : r.status === 2 || r.status === 3 ? <Object3D art="refundCoin" alt="" size={96} /> : null}
            </View>
            {r.status === 4 ? null : (
              <BodyText night>
                {r.status === 1 ? `${usdcOf(r.escrow - r.released).toFixed(2)} USDC is still locked.` : r.status === 2 ? "It missed the minimum. Everyone gets refunded." : "Holders vetoed it. Locked USDC goes back."}
              </BodyText>
            )}
            {me?.refunded && !me.claimed ? <BodyText night>{d.problems.length ? "Your USDC is back. The founder changed the token, so yours may only come after the launch." : "Your USDC is back. Your SAFT isn't here yet."}</BodyText> : null}
            {me && !me.claimed && (me.accepted > 0n || me.private_escrow > 0n || me.public_paid > 0n) ? (
              <Button label={me.saft === 0n ? "Claim my refund" : me.refunded ? "Collect my SAFT" : "Claim my SAFT and any refund"} variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Claiming", () => [buildClaimRaise(r, me, wallet.address!, d.saft)])} />
            ) : null}
            {r.status === 3 && me && !me.vetoed_refund && me.saft > 0n ? (
              <Button label="Take my share back" variant="lime" loading={!!sender.busy} disabled={!!sender.busy} onPress={() => send("Refunding", () => [buildRefundVetoed(r)])} />
            ) : null}
          </>
        )}
        {d.problems.length ? <BodyText night strong>{`Zinuk doesn't list this raise. ${d.problems.join(" ")}`}</BodyText> : null}
        <SenderStatus sender={sender} night />
        </Enter>
      </InkPanel>

      {r.status === 0 && p.milestones.length > 0 ? (
        <Card>
          <View style={s.milestoneTop}>
            <Kicker>Milestones</Kicker>
            <Kicker>{`${p.veto_bps / 100}% can veto`}</Kicker>
          </View>
          {p.milestones.map((spec, i) => (
            <View key={i} style={s.planned}>
              <Object3D art="milestoneFlag" alt="" size={36} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.milestoneTitle}>{spec.title}</Text>
                <Text style={s.meta}>{spec.bps / 100}%</Text>
              </View>
              <Text style={s.locked}>Locked</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {r.status >= 1 && r.milestones.length > 0 ? (
        <Card>
          <Kicker>Milestones</Kicker>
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
                      {spec.title}
                    </Text>
                  </View>
                  <Text style={s.milestoneFig}>
                    {usdcOf((r.escrow * BigInt(spec.bps)) / 10000n).toFixed(2)} USDC
                  </Text>
                </View>
                <BodyText>
                  {m.released ? "Released" : m.claimed_at === 0n ? (claimedHere === i ? "Claimed. Reading it back…" : "Locked") : inWindow ? `Veto window: ${clock(ends - now)}. ${vetoPct}% of ${p.veto_bps / 100}% needed` : "Ready to release"}
                </BodyText>
                {m.evidence ? (
                  <Pressable onPress={() => void Linking.openURL(m.evidence)} accessibilityRole="link">
                    <Text style={s.link}>See the proof ↗</Text>
                  </Pressable>
                ) : null}
                {r.status === 1 && isFounder && i === nextMilestone && m.claimed_at === 0n && claimedHere !== i ? (
                  <>
                    <Field label="Link to your proof" value={evidence} onChange={setEvidence} placeholder="https://…" testID="milestone-evidence" />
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
  statusLime: { backgroundColor: theme.colors.accent },
  statusText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "800" },
  link: { color: theme.colors.focus, fontSize: theme.type.label.size, fontWeight: "700" },
  strip: { flexDirection: "row", gap: 4 },
  stripCell: { flex: 1, minWidth: 0, backgroundColor: theme.colors.surface, borderRadius: theme.radius.md, paddingVertical: 8, paddingHorizontal: 4, alignItems: "center", gap: 2 },
  stripOn: { backgroundColor: theme.colors.ink },
  stripDone: { backgroundColor: theme.colors.accentSoft },
  stripText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "800" },
  stripSub: { color: theme.colors.muted, fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  milestone: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12, gap: 8 },
  planned: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  locked: { color: theme.colors.muted, fontSize: theme.type.caption.size, fontWeight: "700" },
  milestoneTop: { flexDirection: "row", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
  milestoneTitle: { color: theme.colors.text, fontSize: theme.type.body.size, fontWeight: "700" },
  milestoneFig: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
