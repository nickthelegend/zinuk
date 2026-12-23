import { Pressable } from "react-native";
import Svg, { Path } from "react-native-svg";

import { canSwitch, setScheme, theme, useScheme } from "../theme";

const SUN = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4";
const MOON = "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z";

/** Night pond or lilac dawn. A native build follows the phone's setting, so there it shows nothing. */
export function SchemeSwitch() {
  const scheme = useScheme();
  if (!canSwitch) return null;
  const dark = scheme === "dark";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dark ? "Light theme" : "Dark theme"}
      onPress={() => setScheme(dark ? "light" : "dark")}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface }}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d={dark ? SUN : MOON} stroke={theme.colors.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}
