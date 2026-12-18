import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { CoinGlyph } from "./art";
import { BrandImage } from "./brand";
import { Button, Skeleton } from "./kit";
import { Object3D } from "./art3d";
import { Tappable } from "./Press";
import { Handle } from "./Handle";
import { juno, type BurnEvent, type Burns } from "../lib/api";
import { EXPLORER_NAME, explorer } from "../lib/chain";
import { useWallet } from "../lib/wallet";
import { useReducedMotion } from "../lib/motion";
import { amountOf, since, useApi, type AsyncState } from "../lib/useApi";
import { theme } from "../theme";
import { CountUp, Enter } from "./Motion";

/**
 * Coins leaving supply, as the coin contracts recorded it.
 *
 * On Stellar a "burn" is a floor redemption: a holder hands coins back to a
 * post's contract and is paid their pro-rata share of its floor vault
 * (`redeem`, recorded as a `trade`/`redeem` event). Every number here comes
 * from the event index (apps/api), each row with its transaction. When the
 * read fails the panel says so; when nothing has been redeemed it says that.
 */

const c = theme.colors;
const POLL_MS = 8_000;

/** The redemption ledger, re-read every few seconds while mounted. Keeps the last good read while refreshing. */
export function useBurns(limit = 12): AsyncState<Burns> {
  const state = useApi(() => juno.burns(limit), [limit]);
  const refresh = useRef(state.refresh);
  refresh.current = state.refresh;
  useEffect(() => {
    const id = setInterval(() => refresh.current(), POLL_MS);
    return () => clearInterval(id);
  }, []);
  return state;
}

/** A 503 carrying "Setup required" is a deployment gap, not an outage: say which. */
function isSetup(state: AsyncState<unknown>): boolean {
  return state.errorStatus === 503 && /setup required/i.test(state.error ?? "");
}

export function kindLabel(event: BurnEvent): string {
  return `Redeemed against the floor · ${amountOf(event.paid, "USDC")} paid`;
}

/** A flame, on the app's 24-unit grid at the 1.9 stroke. Means one thing: coins burned for their floor share. */
export function FlameGlyph({ size = 16, color = c.burnInk, filled = false }: { size?: number; color?: string; filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 21.2c-4 0-6.9-2.8-6.9-6.6 0-3.5 2.4-5.6 3.8-8.4.3 1.9 1.2 3.1 2.5 3.8.2-3.1 1.6-5.6 3.9-7.2-.2 2.8.9 4.6 2.4 6.4 1.2 1.5 2.1 3.1 2.1 5.3 0 3.9-3 6.7-7.8 6.7z"
        fill={filled ? color : "none"}
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      {filled ? (
        <Path d="M12 19c-1.6 0-2.7-1-2.7-2.5 0-1.4 1-2.3 1.6-3.4.5 1 1.1 1.5 1.8 1.8.4-.8.8-1.4 1.4-1.9.6 1 1 1.9 1 2.9 0 1.8-1.3 3.1-3.1 3.1z" fill={c.ink} />
      ) : null}
    </Svg>
  );
}

function ArrowOut({ size = 14, color = c.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M8 16 16 8M9.5 8H16v6.5" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The total, ticking up to a new read (700ms ease; instant under reduced motion). */
function useTicking(target: number | null): number | null {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(target);
  const from = useRef<number | null>(target);
  useEffect(() => {
    if (target === null) return;
    const start = from.current ?? target;
    from.current = target;
    if (reduced || !(target > start) || start === 0) {
      setShown(target);
      return;
    }
    let raf = 0;
    const t0 = Date.now();
    const step = () => {
      const t = Math.min(1, (Date.now() - t0) / 700);
      const eased = 1 - Math.pow(1 - t, 3);
      if (t >= 1) setShown(target);
      else {
        setShown(start + (target - start) * eased);
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);
  return shown;
}

/** The ink panel: coins redeemed against floors across Juno, the USDC paid out, and the newest redemption. */
export function BurnPanel({ burns, onSeeAll }: { burns: AsyncState<Burns>; onSeeAll?: () => void }) {
  const router = useRouter();
  const data = burns.data;
  const shown = useTicking(data ? data.coinsBurned : null);

  if (!data) {
    if (burns.loading) {
      return (
        <View style={s.panel} accessibilityLabel="Reading the redemptions">
          <Text style={s.panelLabel}>Coins redeemed on Juno</Text>
          <Skeleton h={40} w="70%" style={{ backgroundColor: c.inkSoft, marginTop: 12 }} />
          <Skeleton h={14} w="45%" style={{ backgroundColor: c.inkSoft, marginTop: 12 }} />
        </View>
      );
    }
    const setup = isSetup(burns);
    return (
      <View style={s.panel}>
        <Object3D art={setup ? "setupPlug" : "rainCloud"} alt="" size={72} float style={{ marginBottom: 6 }} />
        <Row>
          <FlameGlyph color={c.ember} />
          <Text style={s.panelLabel}>{setup ? "Setup required" : "Could not read the redemptions"}</Text>
        </Row>
        <Text style={s.panelDetail}>{burns.error ?? "The API did not answer."}</Text>
        {setup ? null : <Button label="Try again" variant="lime" onPress={burns.refresh} style={{ alignSelf: "flex-start", marginTop: 14 }} />}
      </View>
    );
  }

  const latest = data.events[0] ?? null;

  return (
    <View style={s.panel}>
      <Row justify="space-between">
        <Row>
          <FlameGlyph color={c.ember} filled />
          <Text style={s.panelLabel}>Coins redeemed on Juno</Text>
        </Row>
        <View style={s.livePill} accessibilityLabel={burns.error ? "Stale: the last read failed" : "Live: re-read every few seconds"}>
          <View style={[s.liveDot, burns.error ? { backgroundColor: c.neg } : null]} />
          <Text style={s.liveText}>{burns.error ? "Stale" : "Live"}</Text>
        </View>
      </Row>

      <View style={s.figureRow}>
        <Text style={[s.figure, { flexShrink: 1 }]} accessibilityLabel={`${data.coinsBurned} coins redeemed`} numberOfLines={1} adjustsFontSizeToFit>
          {Math.round(shown ?? 0).toLocaleString("en-US")}
          <Text style={s.figureUnit}> coins</Text>
        </Text>
        <View style={s.coin}>
          <BrandImage art="flameCoin" alt="" size={76} float="drift" eager />
        </View>
      </View>
      <Text style={s.panelDetail}>Each one burned for its share of a post&apos;s floor vault, 1% left behind for the holders who stay. Stellar testnet, test USDC.</Text>

      <View style={s.split}>
        <SplitFigure label="Paid from floors" value={amountOf(data.paid, "USDC")} hint="to the holders who redeemed" />
        <View style={s.splitRule} />
        <SplitFigure label="Redemptions" value={String(data.total)} hint="each a transaction" />
      </View>

      {latest ? (
        <Tappable
          onPress={() => router.push(`/coin/${latest.coin.address}` as never)}
          to={0.98}
          accessibilityRole="link"
          accessibilityLabel={`Latest: ${latest.quantity} $${latest.coin.symbol} redeemed, ${since(latest.timestamp)} ago. Open the coin.`}
          style={s.latest}
        >
          <CoinGlyph seed={latest.coin.address} size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.latestTitle} numberOfLines={1}>
              {latest.quantity} ${latest.coin.symbol} redeemed · {amountOf(latest.paid, "USDC")}
            </Text>
            <Text style={s.latestDetail} numberOfLines={1}>
              <Handle wallet={latest.wallet} /> · {since(latest.timestamp)} ago
            </Text>
          </View>
          <ArrowOut />
        </Tappable>
      ) : (
        <View style={[s.latest, { paddingVertical: 14 }]}>
          <Text style={[s.latestDetail, { flex: 1 }]}>Nothing redeemed yet. Any holder can redeem against a post&apos;s floor once its auction settles.</Text>
        </View>
      )}

      {onSeeAll && data.events.length > 0 ? (
        <Pressable onPress={onSeeAll} accessibilityRole="link" style={s.seeAll} hitSlop={6}>
          <Text style={s.seeAllText}>Every redemption, with its transaction</Text>
          <ArrowOut color={c.lime} />
        </Pressable>
      ) : null}
    </View>
  );
}

function SplitFigure({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.splitLabel}>{label}</Text>
      <Text style={s.splitValue} numberOfLines={1}>
        <CountUp text={value} />
      </Text>
      <Text style={s.splitHint}>{hint}</Text>
    </View>
  );
}

type Filter = "all" | "mine";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "mine", label: "Mine" },
];

/** Filter chips: ink on white for the active one, outline for the rest, 44pt tall. */
export function BurnFilters({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  return (
    <View style={s.chips} accessibilityRole="tablist">
      {FILTERS.map((f) => {
        const on = f.id === value;
        return (
          <Tappable key={f.id} onPress={() => onChange(f.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.chip, on ? s.chipOn : null]}>
            <Text style={[s.chipText, on ? s.chipTextOn : null]}>{f.label}</Text>
          </Tappable>
        );
      })}
    </View>
  );
}

/** One redemption: the coin, who, how many, what it paid, when. Opens the transaction. */
export function BurnRow({ event, first }: { event: BurnEvent; first?: boolean }) {
  const router = useRouter();
  return (
    <View style={[s.row, first ? null : s.rowRule]}>
      <Tappable
        onPress={() => router.push(`/coin/${event.coin.address}` as never)}
        to={0.98}
        accessibilityRole="link"
        accessibilityLabel={`$${event.coin.symbol}: ${event.quantity} coins redeemed for ${amountOf(event.paid, "USDC")}. Open the coin.`}
        style={s.rowMain}
      >
        <CoinGlyph seed={event.coin.address} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>
            ${event.coin.symbol}
            <Text style={s.rowName}> {event.coin.name}</Text>
          </Text>
          <Text style={s.rowDetail} numberOfLines={2}>
            {kindLabel(event)} · <Handle wallet={event.wallet} />
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={s.rowAmount}>−{event.quantity}</Text>
          <Text style={s.rowAge}>{since(event.timestamp)} ago</Text>
        </View>
      </Tappable>
      <Pressable onPress={() => void Linking.openURL(explorer("tx", event.txHash))} accessibilityRole="link" accessibilityLabel={`Open the transaction on ${EXPLORER_NAME}`} style={s.txLink}>
        <Text style={s.txText}>
          tx {event.txHash.slice(0, 8)}…{event.txHash.slice(-6)} · {EXPLORER_NAME}
        </Text>
        <ArrowOut size={12} />
      </Pressable>
    </View>
  );
}

/** The newest redemptions on one sheet, with filter chips, and honest empty/error states. */
export function BurnList({ burns, limit }: { burns: AsyncState<Burns>; limit?: number }) {
  const wallet = useWallet();
  const [filter, setFilter] = useState<Filter>("all");
  const events = (burns.data?.events ?? []).filter((e) => filter === "all" || e.wallet === wallet.address).slice(0, limit);
  return (
    <View style={{ gap: 12 }}>
      <BurnFilters value={filter} onChange={setFilter} />
      <View style={s.sheet}>
        {!burns.data && burns.loading ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Skeleton h={40} />
            <Skeleton h={40} />
          </View>
        ) : !burns.data ? (
          <View style={{ padding: 16, gap: 6 }}>
            <Text style={s.rowTitle}>{isSetup(burns) ? "Setup required" : "Could not read the redemptions"}</Text>
            <Text style={s.rowDetail}>{burns.error}</Text>
          </View>
        ) : events.length === 0 ? (
          <View style={{ padding: 16, gap: 6, alignItems: "flex-start" }}>
            <Object3D art="flameVault" alt="" size={72} float />
            <Text style={s.rowTitle}>{filter === "all" ? "No redemptions yet" : wallet.address ? "You have not redeemed yet" : "Sign in to see yours"}</Text>
            <Text style={s.rowDetail}>Redeem from any coin page: the coin burns and its floor share comes back in USDC.</Text>
          </View>
        ) : (
          events.map((event, i) => (
            <Enter key={event.id} index={i}>
              <BurnRow event={event} first={i === 0} />
            </Enter>
          ))
        )}
      </View>
    </View>
  );
}

function Row({ children, justify }: { children: React.ReactNode; justify?: "space-between" }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 8, justifyContent: justify }}>{children}</View>;
}

const tabular = { fontVariant: ["tabular-nums" as const] };

const f = StyleSheet.create({
  coinBurn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
    padding: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: c.surface,
  },
  coinBurnIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.burnSoft, alignItems: "center", justifyContent: "center" },
  coinBurnFigure: { color: c.burnInk, fontSize: theme.type.lead.size, fontWeight: "800", letterSpacing: -0.2, ...tabular },
  coinBurnDetail: { color: c.muted, fontSize: theme.type.caption.size, lineHeight: 16, ...tabular },
  card: { backgroundColor: c.surface, borderRadius: theme.radius.lg, padding: 16, gap: 12, alignSelf: "stretch" },
  title: { color: c.text, fontSize: theme.type.title.size, fontWeight: "700", letterSpacing: -0.4 },
  body: { color: c.muted, fontSize: theme.type.label.size, lineHeight: 20 },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, minWidth: 0, backgroundColor: c.surfaceAlt, borderRadius: theme.radius.md, padding: 12, gap: 2 },
  tileOn: { backgroundColor: c.limeSoft },
  tileLabel: { color: c.muted, fontSize: theme.type.caption.size, fontWeight: "600" },
  tileValue: { color: c.text, fontSize: theme.type.body.size, fontWeight: "700", ...tabular },
  tileHint: { color: c.muted, fontSize: theme.type.micro.size, lineHeight: 14 },
  error: { color: c.neg, fontSize: theme.type.caption.size, lineHeight: 17 },
  receipt: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: "rgba(180,64,10,0.28)",
    backgroundColor: c.surface,
  },
  receiptText: { flex: 1, color: c.burnInk, fontSize: theme.type.caption.size, fontWeight: "600", ...tabular },
  compact: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: theme.radius.md,
    backgroundColor: c.surfaceAlt,
  },
  compactText: { flex: 1, minWidth: 140, color: c.muted, fontSize: theme.type.caption.size, lineHeight: 16, ...tabular },
  compactButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: c.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  compactButtonText: { color: c.onInk, fontSize: theme.type.label.size, fontWeight: "700" },
  moment: {
    flexDirection: "row",
    gap: 14,
    padding: 18,
    borderRadius: theme.radius.lg,
    backgroundColor: c.ink,
    alignSelf: "stretch",
  },
  momentBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255,107,26,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  momentKicker: { color: c.lime, fontSize: theme.type.caption.size, fontWeight: "700" },
  momentFigure: { color: c.onInk, fontSize: theme.type.heading.size, lineHeight: theme.type.heading.height, fontWeight: "800", letterSpacing: -0.5, ...tabular },
  momentBody: { color: "#A9B3A2", fontSize: theme.type.caption.size, lineHeight: 17 },
  momentLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" },
  momentLinkText: { color: c.lime, fontSize: theme.type.caption.size, fontWeight: "600", ...tabular },
});

const s = StyleSheet.create({
  figureRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  coin: { marginTop: 6, marginBottom: -16, marginRight: -4 },
  panel: {
    backgroundColor: c.ink,
    borderRadius: theme.radius.lg,
    padding: 20,
    gap: 6,
    alignSelf: "stretch",
  },
  panelLabel: { color: c.onInk, fontSize: theme.type.label.size, fontWeight: "600", letterSpacing: -0.1 },
  panelDetail: { color: "#A9B3A2", fontSize: theme.type.caption.size, lineHeight: 17 },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: c.inkSoft,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.lime },
  liveText: { color: "#A9B3A2", fontSize: theme.type.micro.size, fontWeight: "600", ...tabular },
  figure: {
    marginTop: 10,
    color: c.lime,
    fontSize: theme.type.display.size,
    lineHeight: theme.type.display.height,
    letterSpacing: theme.type.display.tracking,
    fontWeight: "700",
    ...tabular,
  },
  figureFrac: { color: "#7C8C55", fontWeight: "600" },
  figureUnit: { color: c.onInk, fontSize: theme.type.title.size, fontWeight: "600", letterSpacing: -0.2 },
  split: {
    flexDirection: "row",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(243,247,238,0.16)",
    gap: 12,
  },
  splitRule: { width: StyleSheet.hairlineWidth, backgroundColor: "rgba(243,247,238,0.16)" },
  splitLabel: { color: "#A9B3A2", fontSize: theme.type.caption.size },
  splitValue: { color: c.onInk, fontSize: theme.type.body.size, fontWeight: "700", marginTop: 2, ...tabular },
  splitHint: { color: "#7F8A78", fontSize: theme.type.micro.size, marginTop: 1 },
  latest: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: c.surface,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 56,
  },
  latestTitle: { color: c.text, fontSize: theme.type.label.size, fontWeight: "700", ...tabular },
  latestDetail: { color: c.muted, fontSize: theme.type.caption.size, marginTop: 1 },
  seeAll: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 44, marginBottom: -8 },
  seeAllText: { color: c.lime, fontSize: theme.type.label.size, fontWeight: "600" },

  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.lineStrong,
    backgroundColor: c.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chipOn: { backgroundColor: c.ink, borderColor: c.ink },
  chipText: { color: c.text, fontSize: theme.type.label.size, fontWeight: "500" },
  chipTextOn: { color: c.onInk, fontWeight: "700" },

  sheet: { backgroundColor: c.surface, borderRadius: theme.radius.lg, overflow: "hidden", alignSelf: "stretch" },
  row: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  rowMain: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  rowTitle: { color: c.text, fontSize: theme.type.body.size, fontWeight: "700" },
  rowName: { color: c.muted, fontSize: theme.type.label.size, fontWeight: "500" },
  rowDetail: { color: c.muted, fontSize: theme.type.caption.size, lineHeight: 16, marginTop: 2 },
  rowAmount: { color: c.burnInk, fontSize: theme.type.label.size, fontWeight: "700", ...tabular },
  rowAge: { color: c.muted, fontSize: theme.type.caption.size, marginTop: 2 },
  txLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingLeft: 52 },
  txText: { color: c.muted, fontSize: theme.type.micro.size, ...tabular },

  burned: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: c.burnSoft,
    alignSelf: "flex-start",
  },
  burnedNight: { backgroundColor: "rgba(255,107,26,0.22)" },
  burnedText: { color: c.burnInk, fontSize: theme.type.caption.size, fontWeight: "700", ...tabular },

  notice: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: c.lineStrong,
    backgroundColor: c.surface,
    alignSelf: "stretch",
  },
  noticeTitle: { color: c.text, fontSize: theme.type.label.size, fontWeight: "700" },
  noticeBody: { color: c.muted, fontSize: theme.type.caption.size, lineHeight: 17 },
  noticeLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" },
  noticeToggle: { color: c.text, fontSize: theme.type.caption.size, fontWeight: "700" },
  noticeLinkText: {
    color: c.focus,
    fontSize: theme.type.caption.size,
    fontWeight: "600",
    ...(Platform.OS === "web" ? { textDecorationLine: "underline" as const } : null),
  },
});
