import { useRouter } from "expo-router";
import { Platform, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import styled from "styled-components/native";

import { OnboardingArt } from "../components/art";
import { BrandImage } from "../components/brand";
import { Button, Display } from "../components/kit";
import Landing from "../components/Landing";

/**
 * Onboarding.
 *
 * One screen, one action. Get Started drops straight into the feed — it does
 * not ask for an account, because a social feed behind a login is dead on
 * arrival and the first thing anyone sees should be the product working. A
 * wallet is created later, at the moment someone actually needs one.
 */
export default function Index() {
  // The web build opens on the marketing landing; a phone opens on onboarding.
  return Platform.OS === "web" ? <Landing /> : <Onboarding />;
}

function Onboarding() {
  const router = useRouter();
  return (
    <Page edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        {Platform.OS === "web" ? (
          <Hero>
            <HeroFrame>
              <BrandImage
                art="hero"
                alt="Post cards rising like a staircase toward a glowing token"
                size={432}
                eager
                style={{ width: "100%", height: "auto", aspectRatio: "3 / 2", objectFit: "cover" }}
              />
            </HeroFrame>
            <Coin pointerEvents="none">
              <BrandImage art="flameCoin" alt="" size={92} float="drift" eager />
            </Coin>
          </Hero>
        ) : (
          <Art>
            <OnboardingArt size={320} />
          </Art>
        )}

        {/* What it is, in one line, and that the money is test money. */}
        <Copy>
          <Network>
            <Dot />
            <NetworkText>Test money only</NetworkText>
          </Network>
          <Display>Every post{"\n"}is a market.</Display>
        </Copy>

        <Cta>
          <Button label="Open Juno" tall onPress={() => router.replace("/(tabs)/social")} />
        </Cta>
      </ScrollView>
    </Page>
  );
}

const Page = styled(SafeAreaView)`
  flex: 1;
  background-color: ${(p) => p.theme.colors.bg};
  padding-horizontal: ${(p) => p.theme.space(6)}px;
  padding-bottom: ${(p) => p.theme.space(4)}px;
`;

const Art = styled.View`
  flex: 1;
  align-items: center;
  justify-content: center;
`;

const Hero = styled.View`
  padding-top: ${(p) => p.theme.space(4)}px;
  padding-bottom: ${(p) => p.theme.space(6)}px;
`;

const HeroFrame = styled.View`
  border-radius: ${(p) => p.theme.radius.xl}px;
  overflow: hidden;
  background-color: ${(p) => p.theme.colors.ink};
`;

const Coin = styled.View`
  position: absolute;
  right: -6px;
  bottom: 4px;
`;

const Copy = styled.View`
  gap: ${(p) => p.theme.space(3)}px;
  padding-bottom: ${(p) => p.theme.space(6)}px;
`;

const Cta = styled.View`
  margin-top: auto;
`;

const Network = styled.View`
  flex-direction: row;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  background-color: ${(p) => p.theme.colors.surface};
`;

const Dot = styled.View`
  width: 6px;
  height: 6px;
  border-radius: 3px;
  background-color: ${(p) => p.theme.colors.pos};
`;

const NetworkText = styled.Text`
  font-size: ${(p) => p.theme.type.caption.size}px;
  font-weight: 700;
  color: ${(p) => p.theme.colors.muted};
`;
