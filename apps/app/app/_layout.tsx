import "../lib/polyfills";

import { Stack, usePathname } from "expo-router";
import { useEffect } from "react";
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider } from "styled-components/native";

import { FloorPanel } from "../components/Floor";
import { WalletProvider } from "../lib/wallet";
import { theme } from "../theme";
import { ScreenFade } from "../components/Motion";

/**
 * The app shell.
 *
 * Light throughout and pinned there: `userInterfaceStyle` is "light" in
 * app.json, so a phone in dark mode does not get a half-inverted version of a
 * palette that was validated against a light surface.
 *
 * `GestureHandlerRootView` has to be the outermost view, not a wrapper further
 * down: native gesture recognizers are attached relative to it, and a detector
 * mounted outside its subtree silently never fires.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <ThemeProvider theme={theme}>
    <PhoneFrame>
      <SafeAreaProvider>
        <WalletProvider>
          <StatusBar style="dark" />
          <Stack
            // Native already slides stack screens in; the web build had no transition at all.
            screenLayout={Platform.OS === "web" ? ScreenFade : undefined}
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.colors.bg },
              animation: "slide_from_right",
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="coin/[address]" />
            <Stack.Screen name="trader/[wallet]" />
            <Stack.Screen name="post/[id]" />
            <Stack.Screen name="burns" />
            <Stack.Screen name="raises" />
            <Stack.Screen name="raise/[id]" />
            <Stack.Screen name="creators" />
            <Stack.Screen name="send" />
          </Stack>
        </WalletProvider>
      </SafeAreaProvider>
    </PhoneFrame>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/**
 * On web, the app is a phone-width column in the middle of the window.
 *
 * Juno is a phone app. Opened on a laptop, react-native-web stretched every
 * screen to 1500px: a feed image the size of the monitor and a tab bar with
 * five icons a hand-span apart. A judge's first look is usually a laptop, so
 * the web build keeps the proportions the app was designed at — 480pt at most,
 * centred on the canvas colour, full width on an actual phone. Native builds
 * are untouched.
 */
/**
 * What the browser draws that React Native does not: a visible keyboard focus
 * ring on every control (React Native Web's pressables are focusable divs and
 * otherwise show nothing), and CSS motion switched off under reduced motion.
 * The app's own animations read `useReducedMotion` separately.
 */
const WEB_CSS = `
  :focus { outline: none; }
  :focus-visible { outline: 3px solid ${theme.colors.focus}; outline-offset: 2px; border-radius: 12px; }
  ::selection { background: ${theme.colors.lime}; color: ${theme.colors.ink}; }
  @keyframes juno-bob { 0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); } 50% { transform: translate3d(0, -10px, 0) rotate(-2deg); } }
  @keyframes juno-drift { 0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); } 50% { transform: translate3d(-6px, -8px, 0) rotate(3deg); } }
  .juno-float { will-change: transform; }
  .juno-float-bob { animation: juno-bob 8s ease-in-out infinite; }
  .juno-float-drift { animation: juno-drift 11s ease-in-out infinite; }
  @keyframes juno-soft { 0%, 100% { transform: translate3d(0, 0, 0); } 50% { transform: translate3d(0, -4px, 0); } }
  .juno-float-soft { animation: juno-soft 6s ease-in-out infinite; }
  @media (prefers-reduced-motion: reduce) {
    .juno-float { animation: none !important; }
    *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
  }
`;

function useWebCss() {
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const tag = document.createElement("style");
    tag.setAttribute("data-juno", "a11y");
    tag.textContent = WEB_CSS;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, []);
}

function PhoneFrame({ children }: { children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  useWebCss();
  if (Platform.OS !== "web") return <>{children}</>;
  // The landing at `/` is a full-width web page, not a phone screen.
  if (pathname === "/") return <View style={{ flex: 1 }}>{children}</View>;
  // From 1000px there is room for one object beside the phone: the live floor panel.
  return (
    <View style={frame.canvas}>
      <View style={frame.phone}>{children}</View>
      {width >= 1000 ? <FloorRail /> : null}
    </View>
  );
}

/** Beside the phone on desktop: the USDC held in post floors and the newest fill, read live from testnet. */
function FloorRail() {
  return (
    <ScrollView style={frame.rail} contentContainerStyle={frame.railBody} showsVerticalScrollIndicator={false}>
      <FloorPanel />
    </ScrollView>
  );
}

const frame = StyleSheet.create({
  canvas: { flex: 1, flexDirection: "row", justifyContent: "center", gap: 56, backgroundColor: "#C9D6C1" },
  phone: {
    flex: 1,
    width: "100%",
    maxWidth: 480,
    overflow: "hidden",
    backgroundColor: theme.colors.bg,
    boxShadow: "0 0 40px rgba(18,21,14,0.12)",
  },
  rail: { width: 380, flexGrow: 0, flexShrink: 0 },
  railBody: { flexGrow: 1, justifyContent: "center", paddingVertical: 32 },
});
