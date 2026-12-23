import { Image as ExpoImage } from "expo-image";

/**
 * The Zinuk mark: the leaping frog on its violet tile.
 *
 * One picture everywhere — the feed's header, the approval sheet, the web
 * page, the app icon and the favicon — so it is always the same shape. It is
 * bundled with the app, not fetched, so it is there on the first frame.
 */
const MARK = require("../assets/mark.png");

export function ZinukMark({ size = 32 }: { size?: number }) {
  return <ExpoImage source={MARK} style={{ width: size, height: size }} contentFit="contain" accessible={false} />;
}
