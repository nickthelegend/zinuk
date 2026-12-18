import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { useState } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { atproto } from "@juno/sdk";

import { Identicon } from "../components/art";
import { Object3D } from "../components/art3d";
import { Button, Segmented } from "../components/kit";
import { BodyText, Card, CardTitle, Chips, Field, InkPanel, Kicker, Notice, SenderStatus, SubScreen, Tiles, TxLink, useSender } from "../components/Money";
import { shortAddress } from "../lib/chain";
import { buildTip, kolClaim, kolProfile, usdcOf, type KolProfile } from "../lib/extras";
import { useApi } from "../lib/useApi";
import { juno } from "../lib/api";
import { useWallet } from "../lib/wallet";
import { theme } from "../theme";

/**
 * Creators: tip any Bluesky account in USDC, even one that has never heard of
 * Juno. The tip waits in `contracts/kol` under the account's DID. The author
 * claims by posting `juno:<address>`; the contract re-derives the DID from its
 * PLC log, checks the repo commit's signature and the Merkle path to the
 * post, and pays out. Unclaimed tips go back to the tipper after 30 days.
 *
 * From apps/web Kol.tsx, redrawn in the app's own cards.
 */
type Mode = "tip" | "claim";
const MODES = [
  { id: "tip" as const, label: "Tip someone" },
  { id: "claim" as const, label: "Claim my tips" },
];

export default function CreatorsScreen() {
  const wallet = useWallet();
  const [mode, setMode] = useState<Mode>("tip");
  return (
    <SubScreen title="Creators">
      <InkPanel>
        <View style={s.heroRow}>
          {Platform.OS === "web" ? <Object3D art="heartCoin" alt="" size={84} float eager /> : null}
          <Text style={s.hero}>Tip anyone on Bluesky.</Text>
        </View>
        <BodyText night>USDC waits on chain under their DID until they prove the account is theirs with one post. The proof is checked by the contract itself, not by Juno.</BodyText>
      </InkPanel>
      <Segmented items={MODES} value={mode} onChange={setMode} />
      {!wallet.address ? <Notice tone="setup">You need a Juno wallet for both. Sign in from the Profile tab.</Notice> : null}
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
  const pending = profile ? profile.pending.reduce((t, x) => t + BigInt(x.amount), 0n) : 0n;
  const usdc = balances.data?.usdc ?? null;

  return (
    <Card>
      <Kicker>Tip a Bluesky account</Kicker>
      <BodyText>Any Bluesky account. If they don&apos;t claim it in 30 days, you can take it back.</BodyText>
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
                @{profile.handle} · {profile.did}
              </Text>
              <Text style={[s.state, profile.bound ? { color: theme.colors.pos } : null]}>
                {profile.bound ? `Claims to ${shortAddress(profile.bound)}` : `${profile.pending.length} tip${profile.pending.length === 1 ? "" : "s"} waiting · ${usdcOf(pending).toFixed(2)} USDC`}
              </Text>
            </View>
          </View>
          <Field label={`Tip amount · USDC${usdc !== null ? ` (you have ${usdc.toFixed(2)})` : ""}`} value={amount} onChange={setAmount} numeric testID="kol-amount" />
          <Chips items={["1", "2", "5", "10"] as const} value={amount} onPick={setAmount} label={(v) => `${v} USDC`} />
          <Tiles
            items={[
              { label: "waits under", value: "their DID" },
              { label: "claimed with", value: "a signed post" },
              { label: "unclaimed", value: "30-day refund" },
            ]}
          />
          <SenderStatus sender={sender} labels={["Tip sent"]} />
          {sender.hashes.length ? <Notice tone="ok">Tip sent. It waits in the contract until @{profile.handle} claims it.</Notice> : null}
          <Button
            label={`Tip @${profile.handle} ${amount || 0} USDC`}
            tall
            loading={!!sender.busy}
            disabled={!!sender.busy || !Number(amount) || (usdc !== null && Number(amount) > usdc)}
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
      setClaimed(await kolClaim(post.trim(), wallet.address));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <View style={{ alignItems: "center" }}>
        <Object3D art="tipJar" alt="" size={92} float />
      </View>
      <Kicker>Claim the tips sent to your Bluesky account</Kicker>
      <CardTitle>1 · Post this from your Bluesky account</CardTitle>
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
      <CardTitle>2 · Paste the post&apos;s link</CardTitle>
      <Field label="Bluesky post link" value={post} onChange={setPost} placeholder="https://bsky.app/profile/you.bsky.social/post/…" testID="kol-post" />
      <BodyText>Juno fetches the post&apos;s proof from your PDS. The contract re-derives your DID from its PLC log, checks the repo&apos;s signature and the Merkle path to the post, and that the post names your address. Then every tip waiting for you is paid out. Juno&apos;s API submits and pays the fee; the money can only go to the address in the post.</BodyText>
      {error ? <Notice tone={/setup required/i.test(error) ? "setup" : "error"}>{error}</Notice> : null}
      {claimed ? (
        <>
          {claimed.claimTx ? <View style={{ alignItems: "center" }}><Object3D art="partyPopper" alt="" size={88} float /></View> : null}
          <Notice tone="ok">
            Bound {claimed.did} to your address{claimed.claimTx ? ` and claimed ${usdcOf(claimed.claimed).toFixed(2)} USDC` : ". No tips were waiting yet"}.
          </Notice>
          <TxLink hash={claimed.bindTx} label="On-chain proof check" />
          {claimed.claimTx ? <TxLink hash={claimed.claimTx} label="Tips paid out" /> : null}
        </>
      ) : (
        <Button label={busy ? "Verifying on chain…" : "Verify on chain and claim"} tall loading={busy} disabled={busy || !post.trim() || !wallet.address} onPress={() => void claim()} />
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  heroRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  hero: { flex: 1, color: theme.colors.onInk, fontSize: 26, lineHeight: 28, fontWeight: "900", letterSpacing: -0.8 },
  profile: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  name: { color: theme.colors.text, fontSize: theme.type.body.size, fontWeight: "700" },
  did: { color: theme.colors.muted, fontSize: theme.type.caption.size },
  state: { color: theme.colors.muted, fontSize: theme.type.caption.size, fontWeight: "700", marginTop: 2 },
  line: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  lineText: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
});
