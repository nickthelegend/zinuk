import * as Clipboard from "expo-clipboard";
import { Image as ExpoImage } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";

import { Object3D } from "../components/art3d";
import { Button, Placeholder, Skeleton } from "../components/kit";
import { BodyText, Card, Chips, Field, InkPanel, Kicker, Notice, SenderStatus, SubScreen, Tiles, useSender } from "../components/Money";
import { juno } from "../lib/api";
import { API_BASE } from "../lib/chain";
import { buildGift, buildRefundGift, giftStatus, loadMoments, sentGifts, type SentGift } from "../lib/extras";
import { since, useApi } from "../lib/useApi";
import { useWallet } from "../lib/wallet";
import { theme } from "../theme";

/**
 * Money home: put USDC on a post and share a link. The link's secret (after
 * `#`, never sent to a server) is a one-time key that can only sign a claim
 * for the account that claims; the person who opens it makes a passkey, and
 * Juno's web claim page deploys a Stellar smart account for it with the fee
 * sponsored. Unclaimed gifts come back after expiry.
 *
 * From apps/web Send.tsx, redrawn in the app's own cards.
 */
const DAYS = ["1", "7", "30"] as const;
const API_ORIGIN = API_BASE ?? "";

export default function SendScreen() {
  const wallet = useWallet();
  const params = useLocalSearchParams<{ moment?: string }>();
  const moments = useApi(loadMoments, []);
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

  const list = useMemo(() => (moments.data ?? []).filter((m) => m.coin), [moments.data]);
  useEffect(() => {
    if (!sel && list.length) setSel((list.find((m) => m.author === wallet.address) ?? list[0]!).id);
  }, [list, sel, wallet.address]);
  const moment = list.find((m) => m.id === sel) ?? null;
  const usdc = balances.data?.usdc ?? null;

  return (
    <SubScreen title="Send money home" refreshing={sent.refreshing} onRefresh={() => { moments.refresh(); sent.refresh(); }}>
      <InkPanel>
        <View style={s.heroRow}>
          {Platform.OS === "web" ? <Object3D art="envelope" alt="" size={84} float eager /> : null}
          <Text style={s.hero}>USDC with a post, by link.</Text>
        </View>
        <BodyText night>They open the link, make a passkey, and the money lands in their own Stellar account. No app, no seed phrase, no fees for them.</BodyText>
      </InkPanel>

      {link ? (
        <Card lime>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <Kicker>{amount} USDC is on its way</Kicker>
            <Object3D art="megaphone" alt="" size={64} float />
          </View>
          <BodyText>Send this link to them. Whoever opens it first claims it, so send it privately.</BodyText>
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
          <SenderStatus sender={sender} labels={["Gift transaction"]} />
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
            <Kicker>1 · The post</Kicker>
            {moments.error && !moments.data ? (
              <Notice tone={/setup required/i.test(moments.error) ? "setup" : "error"}>{moments.error}</Notice>
            ) : !moments.data ? (
              <Skeleton h={120} />
            ) : list.length === 0 ? (
              <Placeholder art="empty" title="No posts yet" detail="Post a photo or clip first; the money travels with it." />
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.picks}>
                {list.slice(0, 16).map((m) => {
                  const on = m.id === sel;
                  const ext = m.mime === "image/png" ? "png" : m.mime === "image/webp" ? "webp" : m.mime.startsWith("image/") ? "jpg" : null;
                  const still = m.poster ? juno.media(m.poster) : ext ? juno.media(`${API_ORIGIN}/media/${m.mediaHash}.${ext}`) : null;
                  return (
                    <Pressable key={m.id} onPress={() => setSel(m.id)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[s.pick, on ? s.pickOn : null]}>
                      {still ? <ExpoImage source={{ uri: still }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.ink }]} />}
                      <View style={s.pickFoot}>
                        <Text style={s.pickText} numberOfLines={1}>
                          {m.title}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </Card>

          <Card>
            <Kicker>2 · The money</Kicker>
            <Field label={`Amount · USDC${usdc !== null ? ` (you have ${usdc.toFixed(2)})` : ""}`} value={amount} onChange={setAmount} numeric testID="gift-amount" />
            <Chips items={["1", "5", "10", "25"] as const} value={amount} onPick={setAmount} label={(v) => `${v} USDC`} />
            <Kicker>Expires after</Kicker>
            <Chips items={DAYS} value={days} onPick={setDays} label={(v) => (v === "1" ? "1 day" : `${v} days`)} />
            <Tiles
              items={[
                { label: "they get", value: "USDC" },
                { label: "their fee", value: "sponsored" },
                { label: "unclaimed", value: `back in ${days}d` },
              ]}
            />
            <SenderStatus sender={sender} labels={["Gift transaction"]} />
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
          <Kicker>Sent from this device</Kicker>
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
                    #{g.id} · {since(new Date(g.at).toISOString())} ago · {st ? (st.status === 1 ? "claimed" : st.status === 2 ? "refunded" : expired ? "expired, not claimed" : "waiting to be claimed") : "…"}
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
  heroRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  hero: { flex: 1, color: theme.colors.onInk, fontSize: 26, lineHeight: 28, fontWeight: "900", letterSpacing: -0.8 },
  link: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  linkText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
  picks: { gap: 8 },
  pick: { width: 104, height: 136, borderRadius: theme.radius.md, overflow: "hidden", borderWidth: 3, borderColor: "transparent", backgroundColor: theme.colors.surfaceAlt },
  pickOn: { borderColor: theme.colors.lime },
  pickFoot: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 6, backgroundColor: "rgba(18,21,14,0.72)" },
  pickText: { color: theme.colors.onInk, fontSize: theme.type.caption.size, fontWeight: "700" },
  sentRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: 12 },
  sentTitle: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "700" },
  sentMeta: { color: theme.colors.muted, fontSize: theme.type.caption.size },
});
