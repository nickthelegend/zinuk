import React from "react";
import { Platform } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { asset as fileUrl } from "../lib/chain";


/**
 * Zinuk's drawn pieces (docs/ART.md), each a transparent square in
 * `public/pond`. On the web they are plain `<img>` elements, so they keep
 * `alt`, `loading` and their size; native builds load them from the hosted app.
 *
 * `float` is the gentle drift from the root layout's CSS, off under reduced motion.
 */
export const OBJECTS = {
  postCoin: "/pond/camera.webp",
  envelope: "/pond/sealed-letter.webp",
  vault: "/pond/wallet.webp",
  dice: "/pond/seed-jar.webp",
  cap: "/pond/badge-early.webp",
  heartCoin: "/pond/tip-bird.webp",
  trophy: "/pond/badge-top-coin.webp",
  empty: "/pond/frog-sleep.webp",
  success: "/pond/frog-amazed.webp",
  warning: "/pond/frog-sorry.webp",
  wallet: "/pond/wallet.webp",
  curve: "/pond/coin-face.webp",
  lostCompass: "/pond/foggy-pond.webp",
  setupPlug: "/pond/plug.webp",
  rainCloud: "/pond/frog-sorry.webp",
  hourglass: "/pond/frog-count.webp",
  milestoneFlag: "/pond/stone-unlit.webp",
  milestoneUnlock: "/pond/stone-lit.webp",
  refundCoin: "/pond/drops-swap.webp",
  chatBubbles: "/pond/frog-wave.webp",
  tipJar: "/pond/tip-bird.webp",
  binoculars: "/pond/empty-net.webp",
  openEnvelope: "/pond/bud-half.webp",
  balanceScale: "/pond/drops-swap.webp",
  pencilSparkle: "/pond/quill.webp",
  rocketRest: "/pond/launch-pad-dim.webp",
  flameVault: "/pond/drop.webp",
  megaphone: "/pond/lantern.webp",
  partyPopper: "/pond/frog-leap.webp",
  magnifier: "/pond/empty-net.webp",
} as const;

export type ObjectArt = keyof typeof OBJECTS;

export function Object3D({
  art,
  alt,
  size,
  float = false,
  eager = false,
  style,
}: {
  art: ObjectArt;
  /** Empty string when the object only decorates text that already says it. */
  alt: string;
  /** Rendered width and height in px. */
  size: number;
  float?: boolean;
  eager?: boolean;
  style?: React.CSSProperties;
}) {
  if (Platform.OS !== "web") return <ExpoImage source={{ uri: fileUrl(OBJECTS[art]) }} style={{ width: size, height: size }} contentFit="contain" accessible={alt !== ""} accessibilityLabel={alt || undefined} />;
  return React.createElement("img", {
    src: fileUrl(OBJECTS[art]),
    width: size,
    height: size,
    alt,
    "aria-hidden": alt === "" ? true : undefined,
    loading: eager ? "eager" : "lazy",
    decoding: "async",
    draggable: false,
    className: float ? "zinuk-float zinuk-float-soft" : undefined,
    style: { display: "block", width: size, height: size, flexShrink: 0, objectFit: "contain", userSelect: "none", pointerEvents: "none", ...style },
  });
}
