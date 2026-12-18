import React from "react";
import { Platform } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { asset as fileUrl } from "../lib/chain";


/**
 * Juno's 3D object kit (docs/ART-3D.md): one glossy lilac-and-lime object per
 * image, served from `public/art/3d/` on the web build.
 *
 * Like `BrandImage`, these are plain `<img>` elements so they keep `alt`,
 * `loading`, `decoding` and an intrinsic width and height (no layout shift).
 * Every file is a 640px transparent square. Native builds render nothing, and
 * the screens around them read the same without the object. (Native builds now load them from the hosted app.)
 *
 * `float` is the gentle 4px drift defined in the root layout's web CSS
 * (transform only, off under reduced motion).
 */
export const OBJECTS = {
  postCoin: "/art/3d/juno-3d-postcoin.webp",
  envelope: "/art/3d/juno-3d-envelope.webp",
  vault: "/art/3d/juno-3d-vault.webp",
  dice: "/art/3d/juno-3d-dice.webp",
  cap: "/art/3d/juno-3d-cap.webp",
  heartCoin: "/art/3d/juno-3d-heartcoin.webp",
  trophy: "/art/3d/juno-3d-trophy.webp",
  empty: "/art/3d/juno-3d-empty.webp",
  success: "/art/3d/juno-3d-success.webp",
  warning: "/art/3d/juno-3d-warning.webp",
  wallet: "/art/3d/juno-3d-wallet.webp",
  curve: "/art/3d/juno-3d-curve.webp",
  mark: "/art/3d/juno-3d-mark.webp",
  // More objects in the same set (Dec 2026, prompts in docs/ART.md).
  lostCompass: "/art/3d/juno-3d-lost-compass.webp",
  setupPlug: "/art/3d/juno-3d-setup-plug.webp",
  rainCloud: "/art/3d/juno-3d-rain-cloud.webp",
  hourglass: "/art/3d/juno-3d-hourglass.webp",
  milestoneFlag: "/art/3d/juno-3d-milestone-flag.webp",
  milestoneUnlock: "/art/3d/juno-3d-milestone-unlock.webp",
  refundCoin: "/art/3d/juno-3d-refund-coin.webp",
  chatBubbles: "/art/3d/juno-3d-chat-bubbles.webp",
  tipJar: "/art/3d/juno-3d-tip-jar.webp",
  binoculars: "/art/3d/juno-3d-binoculars.webp",
  openEnvelope: "/art/3d/juno-3d-open-envelope.webp",
  balanceScale: "/art/3d/juno-3d-balance-scale.webp",
  pencilSparkle: "/art/3d/juno-3d-pencil-sparkle.webp",
  rocketRest: "/art/3d/juno-3d-rocket-rest.webp",
  flameVault: "/art/3d/juno-3d-flame-vault.webp",
  megaphone: "/art/3d/juno-3d-megaphone.webp",
  partyPopper: "/art/3d/juno-3d-party-popper.webp",
  magnifier: "/art/3d/juno-3d-magnifier.webp",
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
    className: float ? "juno-float juno-float-soft" : undefined,
    style: { display: "block", width: size, height: size, flexShrink: 0, objectFit: "contain", userSelect: "none", pointerEvents: "none", ...style },
  });
}
