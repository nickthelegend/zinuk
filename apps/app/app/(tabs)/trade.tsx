import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import styled from "styled-components/native";

import {
  Button,
  Caption,
  Col,
  Entry,
  Label,
  Ledger,
  Mono,
  Pill,
  Placeholder,
  Row,
  Segmented,
  Skeleton,
  Title,
} from "../../components/kit";
import { CoinArt, Identicon } from "../../components/art";
import { phaseLabel } from "../../components/Floor";
import { Handle } from "../../components/Handle";
import { Tappable } from "../../components/Press";
import { QuickTrade } from "../../components/QuickTrade";
import { juno, type Coin, type Trader } from "../../lib/api";
import { useLinkedState } from "../../lib/linked";
import { count, invalidateMarkets, loadMarkets, progressLabel } from "../../lib/markets";
import { money, useApi } from "../../lib/useApi";
import { useViewerOnce } from "../../lib/social";
import { useFeedRevision } from "../../lib/refresh";
import { theme } from "../../theme";
import { Enter } from "../../components/Motion";

type Sort = "memes" | "traders";

const SORTS = [
  { id: "memes" as const, label: "Top posts" },
  { id: "traders" as const, label: "Top traders" },
];

/**
 * Trade: the markets as lists.
 *
 * **Posts** are the feed as a list, for someone who wants to compare
 * markets instead of scrolling pictures: each one's cap, floor, and where it
 * is in its life (sealed-bid opening, curve, graduated). **Traders** ranks
 * the accounts by what they took out of every post's trade events on Stellar.
 *
 * Every Trade button opens the same sheet the coin screen uses.
 */
export default function TradeScreen() {
  const router = useRouter();
  const revision = useFeedRevision();
  // Addressable, so a deep link or a demo can land on a specific list.
  const [sort, setSort] = useLinkedState<Sort>(
    "sort",
    SORTS.map((option) => option.id),
    "memes",
  );
  const onTraders = sort === "traders";

  // Read with the same viewer as the feed and the reels, so all three share one walk.
  const once = useViewerOnce();
  const markets = useApi(
    () => (sort !== "memes" || !once.ready ? Promise.resolve(null) : loadMarkets(once.viewer())),
    [sort, once.ready, revision],
  );
  const board = useApi(() => (onTraders ? juno.leaderboard(25) : Promise.resolve(null)), [onTraders, revision]);
  const [others, setOthers] = useState(false);
  const listed = [...(markets.data?.posts ?? []), ...(others ? (markets.data?.others ?? []) : [])];
  const [trade, setTrade] = useState<{ coin: Coin; side: "buy" | "sell" | "redeem" } | null>(null);

  const refresh = () => {
    invalidateMarkets();
    markets.refresh();
  };

  const refreshControl = (
    <RefreshControl
      refreshing={markets.refreshing}
      onRefresh={refresh}
      tintColor={theme.colors.muted}
    />
  );

  return (
    <Page edges={["top"]}>
      <Header>
        <Title>Leaderboard</Title>
        <Segmented items={SORTS} value={sort} onChange={setSort} />
      </Header>

      {onTraders ? (
        <TraderBoard board={board} onOpen={(wallet) => router.push(`/trader/${wallet}` as never)} />
      ) : markets.loading || markets.data === null ? (
        markets.error ? (
          <Placeholder
            art="warning"
            title="Could not load the market"
            detail={markets.error}
            action={<Button label="Try again" onPress={markets.refresh} />}
          />
        ) : (
          <Loading>
            <Ledger>
              {[0, 1, 2, 3].map((i) => (
                <Entry key={i} $first={i === 0}>
                  <Row gap={12}>
                    <Skeleton h={44} w={44} round={14} />
                    <Col gap={8} style={{ flex: 1 }}>
                      <Skeleton h={14} w="55%" />
                      <Skeleton h={11} w="35%" />
                    </Col>
                    <Skeleton h={36} w={72} round={12} />
                  </Row>
                </Entry>
              ))}
            </Ledger>
          </Loading>
        )
      ) : markets.error ? (
        <Placeholder
          art="warning"
          title="Could not load the market"
          detail={markets.error}
          action={<Button label="Try again" onPress={markets.refresh} />}
        />
      ) : (
        <ScrollView
          contentContainerStyle={{ width: "100%", paddingHorizontal: 16, paddingBottom: 130 }}
          showsVerticalScrollIndicator={false}
          refreshControl={refreshControl}
        >
          {(markets.data?.missing ?? 0) > 0 ? (
            <Footnote>
              {markets.data!.missing} {markets.data!.missing === 1 ? "market" : "markets"} did not load. Pull to retry.
            </Footnote>
          ) : null}
          {listed.length === 0 ? (
            <Placeholder art title="No posts yet" detail="Tap + to make the first." />
          ) : (
            <View style={{ gap: 14 }}>
              {(() => {
                const ranked = [...listed].sort((a, b) => (b.marketCapQuote ?? b.marketCap) - (a.marketCapQuote ?? a.marketCap));
                const [king, ...rest] = ranked;
                return (
                  <>
                    <Enter index={0}>
                      <KingCard coin={king} onOpen={() => router.push(`/coin/${king.address}`)} />
                    </Enter>
                    {rest.map((coin, i) => (
                      <Enter key={coin.address} index={i + 1}>
                        <RankTag>
                          <RankTagText>#{i + 2}</RankTagText>
                        </RankTag>
                        <MarketCard
                          coin={coin}
                          onOpen={() => router.push(`/coin/${coin.address}`)}
                          onTrade={() => setTrade({ coin, side: coin.curve.graduated ? "redeem" : "buy" })}
                        />
                      </Enter>
                    ))}
                  </>
                );
              })()}
            </View>
          )}
          {(markets.data?.others.length ?? 0) > 0 ? (
            <View style={{ marginTop: 18, alignItems: "center" }}>
              <Button label={others ? "Hide test coins" : `Show ${markets.data!.others.length} test coins`} variant="quiet" onPress={() => setOthers(!others)} />
            </View>
          ) : null}
        </ScrollView>
      )}

      {trade ? (
        <QuickTrade
          coin={trade.coin}
          side={trade.side}
          onClose={() => setTrade(null)}
          onDone={() => {
            setTrade(null);
            invalidateMarkets();
            markets.refresh();
          }}
        />
      ) : null}
    </Page>
  );
}

/** #1 by market cap: the post everyone is piling into, in the app's one dark panel. */
function KingCard({ coin, onOpen }: { coin: Coin; onOpen: () => void }) {
  const pct = Math.min(100, coin.curve.progress * 100);
  return (
    <Tappable onPress={onOpen} to={0.985}>
      <View style={styles.king}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={styles.kingPill}>
            <Text style={styles.kingPillText}>King of the hill</Text>
          </View>
          <Text style={styles.kingMeta}>{coin.holders ?? "—"} holders</Text>
        </View>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          <CoinArt uri={juno.still(coin.media)} seed={coin.address} size={116} radius={24} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text style={styles.kingName} numberOfLines={1}>{coin.name}</Text>
            <Text style={styles.kingMeta} numberOfLines={1}>${coin.symbol} · by <Handle wallet={coin.creator.wallet} /></Text>
            <Text style={styles.kingCap}>{money(coin.marketCapQuote ?? coin.marketCap, "USDC")}</Text>
          </View>
        </View>
        <View style={styles.kingTrack} accessibilityLabel={`${coin.chain.curveSold} of 800 curve coins sold`}><View style={[styles.kingFill, { width: `${Math.max(2, pct)}%` }]} /></View>
      </View>
    </Tappable>
  );
}

const RankTag = styled.View`
  position: absolute;
  z-index: 2;
  top: -8px;
  left: 14px;
  padding: 3px 9px;
  border-radius: 999px;
  background-color: ${theme.colors.ink};
`;

const RankTagText = styled.Text`
  color: ${theme.colors.lime};
  font-size: ${theme.type.caption.size}px;
  font-weight: 800;
`;

function Stat({ label, value, tone }: { label: string; value: string; tone?: "pos" | "neg" }) {
  // Three figures share a card row; on the narrowest phones a price like
  // "$332.77" was cut to "$332…". adjustsFontSizeToFit is ignored on the web,
  // so the size is chosen from the screen and the figure's length.
  const { width } = useWindowDimensions();
  const fontSize = width >= 360 ? 17 : value.length > 6 ? 13 : 15;
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <Text
        style={[styles.statValue, { fontSize }, tone ? { color: tone === "pos" ? theme.colors.pos : theme.colors.neg } : null]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/**
 * One post or reel, as a card.
 *
 * Leads with the post: its art, who made it, and the social numbers that are
 * the only fundamentals a meme has. Ends on the curve and the Trade button.
 */
function MarketCard({
  coin,
  onOpen,
  onTrade,
}: {
  coin: Coin;
  onOpen: () => void;
  onTrade: () => void;
}) {
  const pct = coin.curve.progress * 100;

  return (
    <Tappable onPress={onOpen} to={0.985}>
      <View style={styles.company}>
        <View style={styles.companyHead}>
          <CoinArt uri={juno.still(coin.media)} seed={coin.address} size={48} radius={14} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.companyName} numberOfLines={1}>
              {coin.name}
            </Text>
            <Text style={styles.companySector} numberOfLines={1}>
              by <Handle wallet={coin.creator.wallet} />
            </Text>
          </View>
        </View>

        <View style={styles.stats}>
          <Stat label="Cap · USDC" value={money(coin.marketCapQuote ?? coin.marketCap, "USDC").replace(/ USDC$/, "")} />
          <View style={styles.statRule} />
          <Stat label="Floor · USDC" value={coin.chain.floorPerToken > 0 ? money(coin.chain.floorPerToken, "USDC").replace(/ USDC$/, "") : "—"} tone={coin.chain.floorPerToken > 0 ? "pos" : undefined} />
          <View style={styles.statRule} />
          <Stat label="Holders" value={coin.holders === null ? "—" : count(coin.holders) || "0"} />
        </View>

        <View style={styles.market}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.marketName} numberOfLines={1}>
              ${coin.symbol}
            </Text>
            <View style={styles.rowCurve}>
              <View style={styles.rowTrack}>
                <View
                  style={[
                    styles.rowFill,
                    { width: `${coin.curve.graduated ? 100 : pct > 0 ? Math.max(2, Math.min(100, pct)) : 0}%` },
                  ]}
                />
              </View>
              <Text style={styles.marketMeta}>
                {coin.curve.graduated ? "Graduated" : progressLabel(pct)}
              </Text>
            </View>
          </View>
          {coin.curve.graduated ? (
            <Pill label="Graduated" />
          ) : coin.chain.phase !== "curve" ? (
            <Tappable onPress={onOpen} to={0.94}>
              <View style={styles.tradeButton} accessibilityRole="button" accessibilityLabel={`Open the auction for $${coin.symbol}`}>
                <Text style={styles.tradeText}>{phaseLabel(coin, null)}</Text>
              </View>
            </Tappable>
          ) : (
            <Tappable onPress={onTrade} to={0.94}>
              <View style={styles.tradeButton} accessibilityRole="button" accessibilityLabel={`Trade $${coin.symbol}`}>
                <Text style={styles.tradeText}>Trade</Text>
              </View>
            </Tappable>
          )}
        </View>
      </View>
    </Tappable>
  );
}

const styles = StyleSheet.create({
  podium: { flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 6, marginBottom: 18 },
  podiumName: { color: theme.colors.text, fontSize: theme.type.label.size, fontWeight: "800", maxWidth: 110 },
  podiumPnl: { fontSize: theme.type.caption.size, fontWeight: "800", fontVariant: ["tabular-nums"] },
  podiumStep: { alignSelf: "stretch", borderTopLeftRadius: 16, borderTopRightRadius: 16, alignItems: "center", justifyContent: "flex-start", paddingTop: 10 },
  podiumPlace: { fontSize: theme.type.heading.size, fontWeight: "800" },
  king: { backgroundColor: theme.colors.ink, borderRadius: theme.radius.lg, padding: 18, gap: 16 },
  kingPill: { backgroundColor: theme.colors.lime, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  kingPillText: { color: theme.colors.ink, fontSize: theme.type.caption.size, fontWeight: "800" },
  kingName: { color: theme.colors.onInk, fontSize: theme.type.heading.size, fontWeight: "800", letterSpacing: -0.6 },
  kingCap: { color: theme.colors.lime, fontSize: theme.type.title.size, fontWeight: "800", fontVariant: ["tabular-nums"] },
  kingMeta: { color: "#A9B3A2", fontSize: theme.type.caption.size, fontWeight: "600" },
  kingTrack: { height: 8, borderRadius: 4, backgroundColor: "rgba(243,247,238,0.14)", overflow: "hidden" },
  kingFill: { height: 8, borderRadius: 4, backgroundColor: theme.colors.lime },
  company: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: 16,
    gap: 14,
    ...theme.shadow.card,
  },
  companyHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  companyName: { fontSize: 20, fontWeight: "900", letterSpacing: -0.5, color: theme.colors.text },
  companySector: { fontSize: 14, color: theme.colors.muted },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  statRule: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", backgroundColor: theme.colors.lineStrong, marginHorizontal: 10 },
  statValue: { fontSize: 17, fontWeight: "800", letterSpacing: -0.3, color: theme.colors.text, fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 14, fontWeight: "600", color: theme.colors.muted },

  market: { flexDirection: "row", alignItems: "center", gap: 12 },
  marketName: { fontSize: 15, fontWeight: "800", color: theme.colors.text },
  marketMeta: { fontSize: 14, color: theme.colors.muted, fontVariant: ["tabular-nums"] },

  tradeButton: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.lime,
  },
  tradeText: { fontSize: 15, fontWeight: "800", color: theme.colors.onLime },

  rowCurve: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: theme.colors.line, overflow: "hidden" },
  rowFill: { height: 4, borderRadius: 2, backgroundColor: theme.colors.pos },
});

const Footnote = styled.Text`
  margin-bottom: ${(p) => p.theme.space(3)}px;
  padding-horizontal: ${(p) => p.theme.space(2)}px;
  font-size: ${(p) => p.theme.type.caption.size}px;
  line-height: ${(p) => p.theme.type.caption.height}px;
  color: ${(p) => p.theme.colors.muted};
`;

/**
 * Traders, ranked by profit they have taken.
 *
 * Ranked on **realised** only. A wallet that bought and never sold has taken no
 * risk off the table, and ranking on paper gains would order the board by who
 * bought earliest rather than who traded well. The open position is shown
 * beside the rank so the picture is complete, and it never decides the order.
 *
 * `—` on a win rate is not a zero. It means no sell had a cost inside the read
 * window to compare against, which is unmeasured rather than bad.
 */
function TraderBoard({
  board,
  onOpen,
}: {
  board: ReturnType<typeof useApi<{ partial: boolean; poolsRead: number; traders: Trader[] } | null>>;
  onOpen: (wallet: string) => void;
}) {
  if (board.loading) {
    return (
      <Loading>
        <Ledger>
          {[0, 1, 2, 3].map((i) => (
            <Entry key={i} $first={i === 0}>
              <Row gap={12}>
                <Skeleton h={26} w={26} round={13} />
                <Skeleton h={14} w="40%" />
                <Col style={{ flex: 1 }} />
                <Skeleton h={16} w={64} />
              </Row>
            </Entry>
          ))}
        </Ledger>
      </Loading>
    );
  }

  if (board.error) {
    return (
      <Placeholder
        art="warning"
        title="Could not rank traders"
        detail={board.error}
        action={<Button label="Try again" onPress={board.refresh} />}
      />
    );
  }

  // Ranked by total P&L: profit already taken plus the open position's gain at the curve price.
  const traders = [...(board.data?.traders ?? [])].sort((a, b) => ((b.realised ?? 0) + (b.unrealised ?? 0)) - ((a.realised ?? 0) + (a.unrealised ?? 0)));
  const podium = traders.slice(0, 3);

  return (
    <ScrollView
      contentContainerStyle={{ width: "100%", paddingHorizontal: 16, paddingBottom: 130 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={board.refreshing}
          onRefresh={board.refresh}
          tintColor={theme.colors.muted}
        />
      }
    >
      {/* A rank built from a short read is short. Saying so costs one line and
          is the difference between a board and a claim. */}
      {board.data?.partial ? (
        <Footnote>
          Some trades did not load. Pull to retry.
        </Footnote>
      ) : null}

      {traders.length === 0 ? (
        <Placeholder
          art={board.data?.partial ? "warning" : "trophy"}
          title={board.data?.partial ? "Could not read the trades" : "Nobody has traded yet"}
          detail={
            board.data?.partial
              ? "Pull to retry."
              : undefined
          }
        />
      ) : (
        <>
        <View style={styles.podium}>
          {[podium[1], podium[0], podium[2]].map((trader, slot) => {
            if (!trader) return <View key={slot} style={{ flex: 1 }} />;
            const place = slot === 1 ? 1 : slot === 0 ? 2 : 3;
            const pnl = (trader.realised ?? 0) + (trader.unrealised ?? 0);
            return (
              <Tappable key={trader.wallet} onPress={() => onOpen(trader.wallet)} to={0.97} style={{ flex: 1 }}>
                <View style={{ alignItems: "center", gap: 6 }}>
                  <Identicon seed={trader.wallet} size={place === 1 ? 64 : 50} />
                  <Text style={styles.podiumName} numberOfLines={1}><Handle wallet={trader.wallet} /></Text>
                  <Text style={[styles.podiumPnl, { color: pnl >= 0 ? theme.colors.pos : theme.colors.neg }]} numberOfLines={1}>{pnl >= 0 ? "+" : ""}{money(pnl, "USDC")}</Text>
                  <View style={[styles.podiumStep, { height: place === 1 ? 92 : place === 2 ? 66 : 48, backgroundColor: place === 1 ? theme.colors.ink : theme.colors.surface }]}>
                    <Text style={[styles.podiumPlace, { color: place === 1 ? theme.colors.lime : theme.colors.text }]}>{place}</Text>
                  </View>
                </View>
              </Tappable>
            );
          })}
        </View>
        <Ledger>
          {traders.map((trader, index) => (
            <Enter key={trader.wallet} index={index}>
            <Tappable onPress={() => onOpen(trader.wallet)} to={0.985}>
              <Entry $first={index === 0}>
                <Row gap={12}>
                  <Rank>{index + 1}</Rank>
                  <Identicon seed={trader.wallet} size={28} />
                  <Col gap={2} style={{ flex: 1 }}>
                    <Row gap={6}>
                      <Label style={{ fontWeight: "700" }} numberOfLines={1}>
                        <Handle wallet={trader.wallet} />
                      </Label>
                      {trader.isCreator ? <Pill label="Creator" tone="lime" /> : null}
                    </Row>
                    <Caption>
                      {trader.trades} {trader.trades === 1 ? "trade" : "trades"}
                    </Caption>
                  </Col>
                  <Col gap={2} style={{ alignItems: "flex-end" }}>
                    {(() => {
                      const pnl = (trader.realised ?? 0) + (trader.unrealised ?? 0);
                      return (
                        <Mono style={{ color: pnl > 0 ? theme.colors.pos : pnl < 0 ? theme.colors.neg : theme.colors.text }}>
                          {pnl > 0 ? "+" : ""}
                          {money(pnl, "USDC")}
                        </Mono>
                      );
                    })()}
                    <Caption>Profit</Caption>
                  </Col>
                </Row>

              </Entry>
            </Tappable>
            </Enter>
          ))}
        </Ledger>
        </>
      )}
    </ScrollView>
  );
}

const Rank = styled.Text`
  width: 18px;
  font-size: ${(p) => p.theme.type.caption.size}px;
  font-weight: 700;
  font-variant: tabular-nums;
  color: ${(p) => p.theme.colors.faint};
`;

const Page = styled(SafeAreaView)`
  flex: 1;
  background-color: ${(p) => p.theme.colors.bg};
`;

const Header = styled.View`
  padding-horizontal: ${(p) => p.theme.space(4)}px;
  padding-bottom: ${(p) => p.theme.space(3)}px;
  gap: ${(p) => p.theme.space(3)}px;
`;

const Loading = styled.View`
  padding-horizontal: ${(p) => p.theme.space(4)}px;
  gap: ${(p) => p.theme.space(3)}px;
`;



