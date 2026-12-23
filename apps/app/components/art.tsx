import { Image, View } from "react-native";
import Svg, { Circle, Rect } from "react-native-svg";

import { theme } from "../theme";

const colors = theme.colors;

/** Shown where a coin has no artwork of its own. */
export function CoinGlyph({ size = 48, seed = "" }: { size?: number; seed?: string }) {
  // Derived from the mint so the same coin always gets the same figure — the
  // address is the data, not a random fallback.
  const hash = [...seed].reduce((total, char) => total + char.charCodeAt(0), 0);
  const palette = [colors.series[0], colors.series[1], colors.series[2], colors.series[3]];
  const fill = palette[hash % palette.length];
  const second = palette[(hash + 2) % palette.length];

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Rect width={48} height={48} rx={14} fill={colors.surfaceAlt} />
      <Circle cx={18 + (hash % 7)} cy={20 + (hash % 5)} r={11} fill={fill} opacity={0.9} />
      <Circle cx={30 - (hash % 5)} cy={30 - (hash % 6)} r={9} fill={second} opacity={0.75} />
    </Svg>
  );
}


/**
 * A coin's artwork, or the mark derived from its mint when there is none.
 *
 * Most Zinuk coins carry real media. The ones that do not get the server's
 * identicon, which arrives as an SVG data URI — and those crash the iOS image
 * loader outright ("URI parsing error"), so `juno.media` strips them. What was
 * left behind was an empty grey square on every unmediated coin in the market
 * list, which reads as a broken image rather than as a coin without a picture.
 *
 * Drawing the same seed as SVG gives the coin a stable identity here without
 * asking the image loader to parse anything.
 */
export function CoinArt({
  uri,
  seed,
  size = 48,
  radius = 16,
}: {
  /** Already passed through `juno.media` — null when there is no loadable image. */
  uri: string | null;
  /** The coin's mint, so the drawn mark is the same one everywhere. */
  seed: string;
  size?: number;
  radius?: number;
}) {
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: colors.surfaceAlt,
        }}
      />
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: colors.surfaceAlt,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <CoinGlyph seed={seed} size={size} />
    </View>
  );
}

/**
 * A seeded avatar, drawn rather than fetched.
 *
 * The server's identicon is an `data:image/svg+xml` URI. That renders in a
 * browser and makes iOS throw "URI parsing error" out of RCTImageManager,
 * which takes the screen down with it — so on native the same idea is drawn
 * directly. The figure is derived from the wallet address, so the same person
 * always gets the same mark: the address *is* the data, not a placeholder
 * standing in for a missing avatar.
 */
export function Identicon({ seed, size = 26 }: { seed: string; size?: number }) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const pick = (shift: number) => Math.abs(h >> shift);
  const palette = [colors.series[0], colors.series[1], colors.series[2], colors.series[3], colors.pos];
  const back = palette[pick(0) % palette.length];
  const front = palette[(pick(8) + 2) % palette.length];

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Circle cx={24} cy={24} r={24} fill={back} opacity={0.22} />
      <Circle cx={16 + (pick(4) % 10)} cy={18 + (pick(12) % 10)} r={9} fill={back} />
      <Circle cx={30 - (pick(16) % 8)} cy={30 - (pick(20) % 8)} r={7} fill={front} opacity={0.85} />
    </Svg>
  );
}
