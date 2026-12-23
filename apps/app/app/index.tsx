import { useRouter } from "expo-router";
import { Image, Platform, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import styled from "styled-components/native";

import { Button } from "../components/kit";
import { ZinukMark } from "../components/logo";
import { SchemeSwitch } from "../components/SchemeSwitch";
import { asset } from "../lib/chain";
import { theme, useScheme } from "../theme";

/**
 * The first screen: the pond, one line, one button.
 *
 * The button goes straight to the feed. No account is asked for here; a wallet
 * is made at the moment somebody needs one.
 */
export default function Index() {
  const router = useRouter();
  const scheme = useScheme();
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  const light = scheme === "light";
  const scene = asset(`/pond/your-leap${light ? "-light" : ""}-${wide ? "wide" : "tall"}.webp`);
  const color = light ? "#1a0d3d" : "#f4efff";
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      {scene ? <Image source={{ uri: scene }} style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }} resizeMode="cover" accessible={false} /> : null}
      <Page edges={["top", "bottom"]}>
        <Top>
          <ZinukMark size={40} />
          <Text style={{ flex: 1, fontSize: 24, fontWeight: "800", letterSpacing: -0.6, color }}>Zinuk</Text>
          <SchemeSwitch />
        </Top>
        <Text role="heading" aria-level={1} style={{ fontSize: wide ? 84 : 52, lineHeight: wide ? 86 : 54, fontWeight: "800", letterSpacing: wide ? -3 : -1.8, color, marginTop: wide ? 40 : 28 }}>
          {"Every post\nis a coin."}
        </Text>
        <View style={{ marginTop: "auto", width: "100%", maxWidth: 440, gap: 12 }}>
          <Text style={{ alignSelf: "flex-start", fontSize: 14, fontWeight: "700", color, backgroundColor: light ? "rgba(255,255,255,0.86)" : "rgba(14,7,32,0.72)", borderRadius: 999, overflow: "hidden", paddingHorizontal: 12, paddingVertical: 6 }}>Test money only</Text>
          <Button label="Open Zinuk" tall onPress={() => (Platform.OS === "web" ? router.push("/(tabs)/social") : router.replace("/(tabs)/social"))} />
        </View>
      </Page>
    </View>
  );
}

const Page = styled(SafeAreaView)`
  flex: 1;
  width: 100%;
  max-width: 1240px;
  align-self: center;
  padding: 16px 20px 24px;
`;

const Top = styled.View`
  flex-direction: row;
  align-items: center;
  gap: 10px;
`;
