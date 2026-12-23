import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { Object3D, type ObjectArt } from "./art3d";
import { ChevronLeft } from "./kit";
import { Tappable } from "./Press";
import { TransactionProgress } from "./TradeSheet";
import type { TxStep } from "../lib/api";
import { describeTxError, EXPLORER_NAME, explorer } from "../lib/chain";
import { useTabBarHeight } from "../lib/tabbar";
import { useWallet, type SendProgress } from "../lib/wallet";
import { theme } from "../theme";
import { CountUp, Landed } from "./Motion";

/**
 * The pieces the launchpad, creators and money-home screens share, cut from
 * the coin page's own cards (components/Floor.tsx): the same white card, ink
 * panel, outlined field, tile row and receipt link, so the Stellar-only
 * screens read as part of the same app rather than a second design.
 */

const c = theme.colors;
const tabular = { fontVariant: ["tabular-nums" as const] };

/** A pushed screen: back button, title, scrolling body with pull to refresh. */
export function SubScreen({
  title,
  right,
  refreshing,
  onRefresh,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const tab = useTabBarHeight().height;
  return (
    <SafeAreaView edges={["top"]} style={m.page}>
      <View style={m.nav}>
        <Tappable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/social" as never))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={m.back}
        >
          <ChevronLeft />
        </Tappable>
        <Text style={m.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        <View style={{ flex: 1 }} />
        {right}
      </View>
      <ScrollView
        contentContainerStyle={[m.body, { paddingBottom: tab + 32 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.muted} /> : undefined}
      >
        <View style={m.column}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({ children, style, lime }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; lime?: boolean }) {
  return <View style={[m.card, lime ? m.cardLime : null, style]}>{children}</View>;
}

export function InkPanel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[m.ink, style]}>{children}</View>;
}

/** The one picture at the top of a money screen: the object, large, on Zinuk's lilac, and one line. */
export function Scene({ art, title, chip, children }: { art: ObjectArt; title: string; chip?: string; children?: React.ReactNode }) {
  return (
    <View style={m.scene}>
      <View style={m.sceneArt} pointerEvents="none">
        <Object3D art={art} alt="" size={188} eager />
      </View>
      {chip ? (
        <View style={m.sceneChip}>
          <Text style={m.sceneChipText}>{chip}</Text>
        </View>
      ) : null}
      <Text style={m.sceneTitle} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** "Zinuk sample" beside a name, once per object. */
export function SampleChip() {
  return (
    <View style={m.sample}>
      <Text style={m.sampleText}>Zinuk sample</Text>
    </View>
  );
}

export function Kicker({ children, night }: { children: React.ReactNode; night?: boolean }) {
  return <Text style={[m.kicker, night ? { color: theme.colors.onInkMuted } : null]}>{children}</Text>;
}

export function CardTitle({ children, night }: { children: React.ReactNode; night?: boolean }) {
  return <Text style={[m.cardTitle, night ? { color: c.onInk } : null]}>{children}</Text>;
}

export function BodyText({ children, night, strong }: { children: React.ReactNode; night?: boolean; strong?: boolean }) {
  return <Text style={[m.bodyText, night ? { color: "rgba(244,239,255,0.78)" } : null, strong ? { color: night ? c.onInk : c.text, fontWeight: "600" } : null]}>{children}</Text>;
}

export function BigFigure({ children, unit, night }: { children: React.ReactNode; unit?: string; night?: boolean }) {
  return (
    <Text style={[m.big, night ? { color: c.accentText } : null]} numberOfLines={1} adjustsFontSizeToFit>
      {children}
      {unit ? <Text style={[m.bigUnit, night ? { color: c.onInk } : null]}> {unit}</Text> : null}
    </Text>
  );
}

/** Three figures in tiles, the coin card's own tile row. */
export function Tiles({ items }: { items: { label: string; value: string; on?: boolean }[] }) {
  return (
    <View style={m.tiles}>
      {items.map((t) => (
        <View key={t.label} style={[m.tile, t.on ? m.tileOn : null]}>
          <Text style={m.tileLabel} numberOfLines={2}>
            {t.label}
          </Text>
          <Text style={m.tileValue} numberOfLines={1} adjustsFontSizeToFit>
            <CountUp text={t.value} />
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  numeric,
  mono,
  multiline,
  testID,
  autoCapitalize = "none",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  numeric?: boolean;
  mono?: boolean;
  multiline?: boolean;
  testID?: string;
  autoCapitalize?: "none" | "characters" | "sentences" | "words";
}) {
  return (
    <View style={m.field}>
      <Text style={m.tileLabel}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={(text) => onChange(numeric ? text.replace(/[^0-9.]/g, "") : text)}
        keyboardType={numeric ? "decimal-pad" : "default"}
        placeholder={placeholder}
        placeholderTextColor={c.faint}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        multiline={multiline}
        style={[m.fieldInput, mono ? m.mono : null, multiline ? { minHeight: 64, textAlignVertical: "top" } : null]}
        accessibilityLabel={label}
      />
    </View>
  );
}

/** Quick amounts, as chips. */
export function Chips<T extends string>({ items, value, onPick, label = (v: T) => v, night }: { items: readonly T[]; value: string; onPick: (v: T) => void; label?: (v: T) => string; night?: boolean }) {
  return (
    <View style={m.chips}>
      {items.map((item) => {
        const on = item === value;
        return (
          <Pressable key={item} onPress={() => onPick(item)} style={[m.chip, night ? m.chipNight : null, on ? (night ? m.chipNightOn : m.chipOn) : null]} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[m.chipText, night ? { color: on ? c.onAccent : c.onInk } : on ? m.chipTextOn : null]}>{label(item)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Notice({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "setup" | "error" | "ok" }) {
  return (
    <View style={[m.notice, tone === "setup" ? m.noticeSetup : tone === "error" ? m.noticeError : tone === "ok" ? m.noticeOk : null]} accessibilityRole={tone === "error" ? "alert" : undefined}>
      <Text style={[m.noticeText, tone === "error" ? { color: c.neg } : null]}>{children}</Text>
    </View>
  );
}

function ArrowOut({ size = 12, color = c.focus }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M8 16 16 8M9.5 8H16v6.5" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** "Tip sent on stellar.expert", opening the transaction. */
export function TxLink({ hash, label, night }: { hash: string; label?: string; night?: boolean }) {
  return (
    <Pressable testID="tx-link" onPress={() => void Linking.openURL(explorer("tx", hash))} accessibilityRole="link" style={m.txLink}>
      <Text style={[m.txText, night ? { color: c.accentText } : null]}>
        {label ? `${label} on ${EXPLORER_NAME}` : `View on ${EXPLORER_NAME}`}
      </Text>
      <ArrowOut color={night ? c.accent : c.focus} />
    </Pressable>
  );
}

/**
 * Sends steps through the wallet (approval sheet, device signature, Horizon
 * confirmation) and keeps what the screen needs to show: progress, the
 * error in words, the hashes that landed.
 */
export function useSender() {
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hashes, setHashes] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ labels: string[]; at: SendProgress } | null>(null);
  async function run(label: string, build: () => TxStep[] | Promise<TxStep[]>, after?: (hashes: string[]) => void | Promise<void>): Promise<string[] | null> {
    setBusy(label);
    setError(null);
    setHashes([]);
    setProgress(null);
    try {
      if (!wallet.address) await wallet.connect();
      const steps = await build();
      const labels = steps.map((s) => s.label);
      const sent = await wallet.send(steps, { onProgress: (at) => setProgress({ labels, at }) });
      setHashes(sent.hashes);
      await after?.(sent.hashes);
      return sent.hashes;
    } catch (caught) {
      const failure = describeTxError(caught);
      if (!failure.cancelled) setError(failure.message);
      return null;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }
  const reset = () => {
    setError(null);
    setHashes([]);
  };
  return { busy, error, hashes, progress, run, reset };
}

export function SenderStatus({ sender, night, labels }: { sender: ReturnType<typeof useSender>; night?: boolean; labels?: string[] }) {
  return (
    <>
      {sender.progress ? <TransactionProgress labels={sender.progress.labels} at={sender.progress.at} /> : null}
      {sender.error ? <Landed><Notice tone="error">{sender.error}</Notice></Landed> : null}
      {sender.hashes.map((h, i) => (
        <Landed key={h}>
          <TxLink hash={h} label={labels?.[i]} night={night} />
        </Landed>
      ))}
    </>
  );
}

const m = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.bg },
  nav: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  title: { color: c.text, fontSize: theme.type.screen.size, lineHeight: theme.type.screen.height, letterSpacing: theme.type.screen.tracking, fontWeight: "800", flexShrink: 1 },
  body: { paddingHorizontal: 16, paddingTop: 4 },
  column: { width: "100%", maxWidth: 640, alignSelf: "center", gap: 14 },
  card: { backgroundColor: c.surface, borderRadius: theme.radius.lg, padding: 16, gap: 12 },
  cardLime: { borderWidth: 2, borderColor: c.accent },
  ink: { backgroundColor: c.ink, borderRadius: theme.radius.lg, padding: 18, gap: 12 },
  scene: { backgroundColor: theme.colors.lilacSoft, borderRadius: theme.radius.xl, padding: 20, minHeight: 208, justifyContent: "space-between", alignItems: "flex-start", gap: 12, overflow: "hidden" },
  sceneArt: { position: "absolute", right: -18, bottom: -10 },
  sceneTitle: { color: c.text, fontSize: 30, lineHeight: 32, fontWeight: "900", letterSpacing: -1, maxWidth: "52%" },
  sceneChip: { backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  sceneChipText: { color: c.text, fontSize: theme.type.caption.size, fontWeight: "700" },
  sample: { alignSelf: "flex-start", backgroundColor: theme.colors.lilacSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  sampleText: { color: c.text, fontSize: 14, fontWeight: "700" },
  kicker: { color: c.muted, fontSize: theme.type.label.size, fontWeight: "700" },
  cardTitle: { color: c.text, fontSize: theme.type.title.size, fontWeight: "700", letterSpacing: -0.4 },
  bodyText: { color: c.muted, fontSize: theme.type.label.size, lineHeight: 20 },
  big: { color: c.text, fontSize: theme.type.heading.size, fontWeight: "800", letterSpacing: -0.6, ...tabular },
  bigUnit: { color: c.muted, fontSize: theme.type.lead.size, fontWeight: "700" },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, minWidth: 0, backgroundColor: c.surfaceAlt, borderRadius: theme.radius.md, padding: 12, gap: 2 },
  tileOn: { backgroundColor: c.accentSoft },
  tileLabel: { color: c.muted, fontSize: theme.type.caption.size, fontWeight: "600" },
  tileValue: { color: c.text, fontSize: theme.type.lead.size, fontWeight: "800", letterSpacing: -0.2, ...tabular },
  field: { borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.lineStrong, paddingHorizontal: 12, paddingVertical: 8, gap: 2, backgroundColor: c.surface },
  fieldInput: { color: c.text, fontSize: theme.type.lead.size, fontWeight: "700", ...tabular, padding: 0 },
  mono: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontSize: theme.type.label.size },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: c.lineStrong, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: c.ink, borderColor: c.ink },
  chipNight: { minWidth: 52, borderColor: "rgba(244,239,255,0.28)" },
  chipNightOn: { backgroundColor: c.accent, borderColor: c.accent },
  chipText: { color: c.text, fontSize: theme.type.label.size, fontWeight: "700", ...tabular },
  chipTextOn: { color: c.accentText },
  notice: { borderRadius: theme.radius.md, padding: 12, backgroundColor: c.surfaceAlt },
  noticeSetup: { backgroundColor: c.accentSoft },
  noticeError: { backgroundColor: theme.colors.negSoft },
  noticeOk: { backgroundColor: theme.colors.posSoft },
  noticeText: { color: c.text, fontSize: theme.type.label.size, lineHeight: 20, fontWeight: "600" },
  txLink: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  txText: { color: c.focus, fontSize: theme.type.caption.size, fontWeight: "600", ...tabular },
});
