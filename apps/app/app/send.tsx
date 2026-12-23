import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";

import { Object3D } from "../components/art3d";
import { Button, Placeholder, Skeleton } from "../components/kit";
import { BodyText, Card, CardTitle, Chips, Field, Kicker, Notice, Scene, SenderStatus, SubScreen, useSender } from "../components/Money";
import { juno } from "../lib/api";
import { API_BASE } from "../lib/chain";
import { buildGift, buildRefundGift, giftStatus, loadMoments, sentGifts, type SentGift } from "../lib/extras";
import { loadMarkets, onePerClip } from "../lib/markets";
import { since, useApi } from "../lib/useApi";
import { useWallet } from "../lib/wallet";
import { theme } from "../theme";

/**
 * Money home: put USDC on a post and share a link. The link's secret (after
 * `#`, never sent to a server) is a one-time key that can only sign a claim
 * for the account that claims; the person who opens it makes a passkey, and
 * Zinuk's web claim page deploys a Stellar smart account for it with the fee
 * sponsored. Unclaimed gifts come back after expiry.
 *
 * From apps/web Send.tsx, redrawn in the app's own cards.
 */
const DAYS = ["1", "7", "30"] as const;
const API_ORIGIN = API_BASE ?? "";

export default function SendScreen() {
  const wallet = useWallet();
  const params = useLocalSearchParams<{ moment?: string }>();
  // The same posts the feed shows, plus your own. Files our automated runs uploaded stay out.
  const moments = useApi(async () => {
    const [all, markets] = await Promise.all([loadMoments(), loadMarkets(wallet.address)]);
    const shown = new Set(onePerClip(markets.posts, wallet.address).map((c) => c.address));
    return all.filter((m) => m.coin && (shown.has(m.coin) || m.author === wallet.address));
  }, [wallet.address]);
  const sender = useSender();
  const [sel, setSel] = useState<string | null>(params.moment ?? null);
  const [amount, setAmount] = useState("1");
  const [days, setDays] = useState<(typeof DAYS)[number]>("7");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const balances = useApi(async () => (wallet.address ? juno.balances(wallet.address) : null), [wallet.address, sender.hashes.length]);
  const sent = useApi(async () => {
    if (!wallet.address) return [] as (SentGift & { status: Awaited<ReturnType<typeof giftStatus>> })[];
    const list = await sentGifts(wallet.address);
    return Promise.all(list.map(async (g) => ({ ...g, status: await giftStatus(g.id) })));
  }, [wallet.address, sender.hashes.length]);

  const list = useMemo(() => moments.data ?? [], [moments.data]);
  useEffect(() => {
    if (!sel && list.length) setSel((list.find((m) => m.author === wallet.address) ?? list[0]!).id);
  }, [list, sel, wallet.address]);
  const moment = list.find((m) => m.id === sel) ?? null;
  const usdc = balances.data?.usdc ?? null;

  return (
    <SubScreen title="Send home" refreshing={sent.refreshing} onRefresh={() => { moments.refresh(); sent.refresh(); }}>
      <Scene art="envelope" title="Money home, in a link" chip="Test USDC" />

      {link ? (
        <Card lime>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <CardTitle>{amount} USDC is ready</CardTitle>
            <Object3D art="openEnvelope" alt="" size={96} />
          </View>
          <BodyText strong>Whoever opens it first keeps it.</BodyText>
          <View style={s.link}>
            <Text style={s.linkText} selectable testID="gift-link">
              {link}
            </Text>
          </View>
          <View style={s.row}>
            <Button
              label={copied ? "Copied" : "Copy link"}
              onPress={() => {
                void Clipboard.setStringAsync(link);
                setCopied(true);
              }}
              style={{ flex: 1 }}
            />
            <Button label="Share" variant="ink" onPress={() => void Share.share({ message: link }).catch(() => undefined)} style={{ flex: 1 }} />
          </View>
          <SenderStatus sender={sender} labels={["Gift sent"]} />
          <Button
            label="Send another"
            variant="quiet"
            onPress={() => {
              setLink(null);
              setCopied(false);
              sender.reset();
            }}
          />
        </Card>
      ) : (
        <>
          <Card>
            <Kicker>Goes with</Kicker>
            {moments.error && !moments.data ? (
              <Notice tone={/setup required/i.test(moments.error) ? "setup" : "error"}>{moments.error}</Notice>
            ) : !moments.data ? (
              <Skeleton h={120} />
            ) : list.length === 0 ? (
              <Placeholder art="empty" title="No posts yet" detail="Post something first." />
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.picks}>
                {list.slice(0, 16).map((m) => {
                  const on = m.id === sel;
                  const ext = m.mime === "image/png" ? "png" : m.mime === "image/webp" ? "webp" : m.mime.startsWith("image/") ? "jpg" : null;
                  const still = m.poster ? juno.media(`${API_ORIGIN}${m.poster}`) : ext ? juno.media(`${API_ORIGIN}/media/${m.mediaHash}.${ext}`) : null;
                  return (
                    <Pressable key={m.id} onPress={() => setSel(m.id)} accessibilityRole="radio" accessibilityLabel={m.title} accessibilityState={{ selected: on }} style={[s.pick, on ? s.pickOn : null]}>
                      {still ? <ExpoImage source={{ uri: still }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.ink }]} />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </Card>

          <Card>
            <Field label={`Amount · USDC${usdc !== null ? ` (you have ${usdc.toFixed(2)})` : ""}`} value={amount} onChange={setAmount} numeric testID="gift-amount" />
            <Chips items={["1", "5", "10", "25"] as const} value={amount} onPick={setAmount} />
            <Kicker>They have</Kicker>
            <Chips items={DAYS} value={days} onPick={setDays} label={(v) => (v === "1" ? "1 day" : `${v} days`)} />
            <BodyText>{`Unclaimed? Take it back after ${days === "1" ? "1 day" : `${days} days`}.`}</BodyText>
            <SenderStatus sender={sender} labels={["Gift sent"]} />
            <Button
              label={`Send ${amount || 0} USDC with this post`}
              tall
              loading={!!sender.busy}
              disabled={!!sender.busy || !moment || !Number(amount) || (usdc !== null && Number(amount) > usdc)}
              onPress={() => {
                let built: ReturnType<typeof buildGift> | null = null;
                void sender.run(
                  "Sending",
                  () => {
                    if (!wallet.address || !moment) throw new Error("Sign in to continue.");
                    built = buildGift({ from: wallet.address, moment, amount, days: Number(days) });
                    return [built.step];
                  },
                  () => {
                    if (built?.out.link) setLink(built.out.link);
                  },
                );
              }}
            />
          </Card>
        </>
      )}

      {sent.data && sent.data.length > 0 ? (
        <Card>
          <Kicker>Sent</Kicker>
          {sent.data.map((g) => {
            const st = g.status;
            const expired = st ? Number(st.expires_at) * 1000 < Date.now() : false;
            return (
              <View key={g.id} style={s.sentRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.sentTitle} numberOfLines={1}>
                    {g.amount} USDC · {g.moment}
                  </Text>
                  <Text style={s.sentMeta}>
                    {since(new Date(g.at).toISOString())} ago · {st ? (st.status === 1 ? "Claimed" : st.status === 2 ? "Returned" : expired ? "Not claimed" : "Waiting") : "…"}
                  </Text>
                </View>
                {st?.status === 0 && expired ? <Button label="Take back" variant="quiet" onPress={() => void sender.run("Refunding", () => [buildRefundGift(g.id)], () => sent.refresh())} /> : null}
              </View>
            );
          })}
        </Card>
      ) : null}
    </SubScreen>
  );
}

const s = StyleSheet.create({
  link: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  linkText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
  picks: { gap: 8 },
  pick: { width: 104, height: 136, borderRadius: theme.radius.md, overflow: "hidden", borderWidth: 3, borderColor: "transparent", backgroundColor: theme.colors.surfaceAlt },
  pickOn: { borderColor: theme.colors.accent },
  sentRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  sentTitle: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "700" },
  sentMeta: { color: theme.colors.muted, fontSize: theme.type.caption.size },
});
