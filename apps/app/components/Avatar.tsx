import { avatarOf } from "@zinuk/sdk";
import { Image as ExpoImage } from "expo-image";
import { View } from "react-native";

import { asset } from "../lib/chain";
import { Identicon } from "./art";

/**
 * An account's picture: the same animals as the web app (`avatarOf` in the
 * SDK). Nobody has a profile photo on chain, so these are defaults, and only
 * Zinuk's sample accounts get the cat, fox, bunny, duck and owl.
 *
 * Native builds load it from the hosted app, and draw the plain mark when no
 * host is set.
 */
export function Avatar({ wallet, size = 26 }: { wallet: string; size?: number }) {
  const uri = asset(`/pond/face-${avatarOf(wallet).replace("alien", "otter")}.webp`);
  if (!uri) return <Identicon seed={wallet} size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden" }} accessible={false}>
      <ExpoImage source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />
    </View>
  );
}
