import { Image as ExpoImage } from "expo-image";

/**
 * The Juno mark: the glossy heart, cut out, with nothing behind it.
 *
 * One picture everywhere — the feed's header, the approval sheet, the web
 * page, the app icon and the favicon — so it is always the same shape. It is
 * bundled with the app, not fetched, so it is there on the first frame.
 */
const HEART = require("../assets/juno-mark.png");

export function JunoMark({ size = 32 }: { size?: number }) {
  return <ExpoImage source={HEART} style={{ width: size, height: size }} contentFit="contain" accessible={false} />;
}
