import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { atproto, refundableAt, tipsFrom } from "@zinuk/sdk";

import { Identicon } from "../components/art";
import { Object3D } from "../components/art3d";
import { Button, Segmented } from "../components/kit";
import { BodyText, Card, CardTitle, Chips, Field, Notice, Scene, SenderStatus, SubScreen, TxLink, useSender } from "../components/Money";
import { shortAddress } from "../lib/chain";
import { buildTip, buildTipBack, kolClaim, kolProfile, usdcOf, type KolProfile } from "../lib/extras";
import { useApi } from "../lib/useApi";
import { juno } from "../lib/api";
import { useWallet } from "../lib/wallet";
import { theme } from "../theme";

/**
 * Creators: tip any Bluesky account in USDC, even one that has never heard of
 * Zinuk. The tip waits in `contracts/kol` under the account's DID. The author
 * claims by posting `zinuk:<address>`; the contract re-derives the DID from its
 * PLC log, checks the repo commit's signature and the Merkle path to the
 * post, and pays out. Unclaimed tips go back to the tipper after 30 days.
 *
 * From apps/web Kol.tsx, redrawn in the app's own cards.
 */
type Mode = "tip" | "claim";
const MODES = [
  { id: "tip" as const, label: "Tip" },
  { id: "claim" as const, label: "Claim my tips" },
];

export default function CreatorsScreen() {
  const [mode, setMode] = useState<Mode>("tip");
  return (
    <SubScreen title="Bluesky tips">
      <Scene art="heartCoin" title="Tip anyone on Bluesky" chip="Test tips" />
      <Segmented items={MODES} value={mode} onChange={setMode} />
      {mode === "tip" ? <Tip /> : <Claim />}
    </SubScreen>
  );
}

function Tip() {
  const wallet = useWallet();
  const sender = useSender();
  const [handle, setHandle] = useState("");
  const [profile, setProfile] = useState<KolProfile | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const [amount, setAmount] = useState("1");
  const balances = useApi(async () => (wallet.address ? juno.balances(wallet.address) : null), [wallet.address, sender.hashes.length]);

  async function lookup() {
    setLooking(true);
    setLookError(null);
    setProfile(null);
    sender.reset();
    try {
      setProfile(await kolProfile(handle));
    } catch (error) {
      setLookError(error instanceof Error ? error.message : String(error));
    } finally {
      setLooking(false);
    }
  }
  const usdc = balances.data?.usdc ?? null;

  return (
    <Card>
      <Field label="Bluesky handle" value={handle} onChange={setHandle} placeholder="@handle.bsky.social" testID="kol-handle" />
      <Button label={looking ? "Looking up…" : "Find"} variant="ink" loading={looking} disabled={!handle.trim() || looking} onPress={() => void lookup()} />
      {lookError ? <Notice tone={/setup required/i.test(lookError) ? "setup" : "error"}>{lookError}</Notice> : null}
      {profile ? (
        <>
          <View style={s.profile}>
            {profile.avatar ? <ExpoImage source={{ uri: profile.avatar }} style={s.avatar} /> : <Identicon seed={profile.did} size={48} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>
                {profile.displayName || profile.handle}
              </Text>
              <Text style={s.did} numberOfLines={1}>
                @{profile.handle}
              </Text>
              <Text style={[s.state, profile.bound ? { color: theme.colors.pos } : null]}>
                {profile.bound ? `Claims to ${shortAddress(profile.bound)}` : `${usdcOf(profile.waiting.amount).toFixed(2)} USDC waiting`}
              </Text>
            </View>
          </View>
          <Field label={`Tip amount · USDC${usdc !== null ? ` (you have ${usdc.toFixed(2)})` : ""}`} value={amount} onChange={setAmount} numeric testID="kol-amount" />
          <Chips items={["1", "2", "5", "10"] as const} value={amount} onPick={setAmount} label={(v) => `${v} USDC`} />
          {profile.early ? <Notice tone="setup">This account is from Bluesky's first months and can't claim yet.</Notice> : <SentTips address={wallet.address} sent={sender.hashes.length} />}
          <SenderStatus sender={sender} labels={["Tip sent"]} />
          {sender.hashes.length ? <Notice tone="ok">Tip sent.</Notice> : null}
          <Button
            label={`Tip @${profile.handle} ${amount || 0} USDC`}
            tall
            loading={!!sender.busy}
            disabled={!!sender.busy || profile.early || !(Number(amount) >= 0.1) || (usdc !== null && Number(amount) > usdc)}
            onPress={() =>
              void sender.run("Tipping", () => [buildTip(profile, amount)], async () => {
                setProfile(await kolProfile(profile.handle).catch(() => profile));
              })
            }
          />
        </>
      ) : null}
    </Card>
  );
}

/** Your own tips nobody has claimed yet, with the day from which they can come back. */
function SentTips({ address, sent }: { address: string | null; sent: number }) {
  const sender = useSender();
  const tips = useApi(async () => (address ? tipsFrom(address) : []), [address, sent, sender.hashes.length]);
  const now = Date.now() / 1000;
  return (
    <>
      {(tips.data ?? []).slice(0, 5).map((t) => (
        <View key={String(t.id)} style={[s.row, { alignItems: "center", justifyContent: "space-between" }]}>
          <Text style={[s.did, { flexShrink: 1 }]} numberOfLines={1}>
            {usdcOf(t.amount).toFixed(2)} USDC to {/bsky\.app\/profile\/([^/]+)/.exec(t.uri)?.[1] ?? shortAddress(t.did)}
          </Text>
          {now >= refundableAt(t) ? (
            <Button label="Take it back" variant="quiet" disabled={!!sender.busy} onPress={() => void sender.run("Taking it back", () => [buildTipBack(t.id)])} />
          ) : (
            <Text style={s.did}>Back from {new Date(refundableAt(t) * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</Text>
          )}
        </View>
      ))}
      <SenderStatus sender={sender} labels={["Tip came back"]} />
    </>
  );
}

function Claim() {
  const wallet = useWallet();
  const [post, setPost] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<Awaited<ReturnType<typeof kolClaim>> | null>(null);
  const line = wallet.address ? atproto.claimText(wallet.address) : null;

  async function claim() {
    if (!wallet.address) return;
    setBusy(true);
    setError(null);
    try {
      // The server pays the tips in groups: ask until nothing is left.
      let sum = 0n;
      for (;;) {
        const r = await kolClaim(post.trim(), wallet.address);
        sum += BigInt(r.claimed);
        setClaimed((was) => ({ ...r, bindTx: r.bindTx ?? was?.bindTx ?? null, claimTxs: [...(was?.claimTxs ?? []), ...r.claimTxs], claimed: String(sum) }));
        if (!r.left || !r.claimTxs.length) break;
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>1. Post this line</CardTitle>
      <View style={s.line}>
        <Text style={s.lineText} selectable>
          {line ?? "Sign in to get your line"}
        </Text>
      </View>
      {line ? (
        <View style={s.row}>
          <Button
            label={copied ? "Copied" : "Copy"}
            variant="quiet"
            onPress={() => {
              void Clipboard.setStringAsync(line);
              setCopied(true);
            }}
            style={{ flex: 1 }}
          />
          <Button label="Open Bluesky" variant="ink" onPress={() => void Linking.openURL(`https://bsky.app/intent/compose?text=${encodeURIComponent(line)}`)} style={{ flex: 1 }} />
        </View>
      ) : null}
      <CardTitle>2. Paste its link</CardTitle>
      <Field label="Bluesky post link" value={post} onChange={setPost} placeholder="https://bsky.app/profile/you.bsky.social/post/…" testID="kol-post" />
      {error ? <Notice tone={/setup required/i.test(error) ? "setup" : "error"}>{error}</Notice> : null}
      {claimed ? (
        <>
          {claimed.claimTxs.length ? <View style={{ alignItems: "center" }}><Object3D art="partyPopper" alt="" size={88} float /></View> : null}
          <Notice tone="ok">
            {claimed.claimTxs.length ? `${usdcOf(claimed.claimed).toFixed(2)} USDC is yours.` : "It's you. No tips waiting yet."}
          </Notice>
          {claimed.bindTx ? <TxLink hash={claimed.bindTx} label="On-chain proof check" /> : null}
          {claimed.claimTxs.length ? <TxLink hash={claimed.claimTxs[claimed.claimTxs.length - 1]!} label="Tips paid out" /> : null}
        </>
      ) : (
        <Button label={busy ? "Verifying on chain…" : "Verify on chain and claim"} tall loading={busy} disabled={busy || !post.trim() || !wallet.address} onPress={() => void claim()} />
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  profile: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  name: { color: theme.colors.text, fontSize: theme.type.body.size, fontWeight: "700" },
  did: { color: theme.colors.muted, fontSize: theme.type.caption.size },
  state: { color: theme.colors.muted, fontSize: theme.type.caption.size, fontWeight: "700", marginTop: 2 },
  line: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  lineText: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
});
