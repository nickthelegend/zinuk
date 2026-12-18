import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { useFocusEffect } from "expo-router";

import { motion, useReducedMotion } from "../lib/motion";

/**
 * Reanimated for the moments the phone app did not yet move: a screen arriving, feed cards entering, a heart or eye
 * popping when toggled, and real figures counting up. The existing RN Animated
 * work (sheets, press scale, tab disc) stays as it was.
 *
 * Every piece reads the OS reduce-motion setting: travel and scale go, the
 * fade stays, and count-ups show their final value at once.
 */
const EASE = Easing.bezier(0.23, 1, 0.32, 1);

/** Fade with a 6pt rise each time a tab or screen gains focus. Used as the navigators' `screenLayout`. */
export function ScreenFade({ children, route }: { children: ReactNode; route?: { name: string } }) {
  // Reels are the dark room: fading them in would flash the light canvas behind.
  if (route?.name === "reels") return <>{children}</>;
  return <Fade>{children}</Fade>;
}

function Fade({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const y = useSharedValue(0);
  useFocusEffect(
    useCallback(() => {
      opacity.value = 0;
      opacity.value = withTiming(1, { duration: 220, easing: EASE });
      if (!reduced) {
        y.value = 6;
        y.value = withTiming(0, { duration: 220, easing: EASE });
      }
    }, [reduced, opacity, y]),
  );
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: y.value === 0 ? [] : [{ translateY: y.value }],
  }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

/**
 * A card or row entering for the first time: fade and an 8pt rise, 40ms
 * stagger capped at 8. Only on mount, so refreshes and re-renders never
 * replay it; the ninth item and later appear at once.
 */
export function Enter({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const still = index >= 8;
  const opacity = useSharedValue(still ? 1 : 0);
  const y = useSharedValue(still || reduced ? 0 : 8);
  useEffect(() => {
    if (still) return;
    const delay = index * 40;
    opacity.value = withDelay(delay, withTiming(1, { duration: 240, easing: EASE }));
    if (reduced) y.value = 0;
    else y.value = withDelay(delay, withTiming(0, { duration: 240, easing: EASE }));
    // Mount only: the entrance never replays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (reduced) y.value = 0;
  }, [reduced, y]);
  const anim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: y.value === 0 ? [] : [{ translateY: y.value }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

/**
 * A quick pop when a toggle turns on (like, watch, a step confirming). Off
 * does not pop: taking something back is not news. Skipped under reduced motion.
 */
export function Pop({ on, children }: { on: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const first = useRef(true);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (on && !reduced) {
      scale.value = 0.82;
      scale.value = withSpring(1, { damping: 9, stiffness: 320, mass: 0.6 });
    }
  }, [on, reduced, scale]);
  const anim = useAnimatedStyle(() => ({ transform: scale.value === 1 ? [] : [{ scale: scale.value }] }));
  return <Animated.View style={anim}>{children}</Animated.View>;
}

/** A short emphasis when a status lands (pending → done / refused). */
export function Landed({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(reduced ? 1 : 0.96);
  useEffect(() => {
    opacity.value = withTiming(1, { duration: motion.quick, easing: EASE });
    if (reduced) scale.value = 1;
    else scale.value = withSpring(1, { damping: 14, stiffness: 400, mass: 0.7 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const anim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: scale.value === 1 ? [] : [{ scale: scale.value }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

const NUM = /-?\d[\d,]*(?:\.\d+)?/;

/**
 * Counts the first number in a formatted figure ("1,234.56 USDC", "0.002556",
 * "42%") up from 0 the first time a real value arrives, keeping its decimals,
 * separators and any text around it. Placeholders ("—", "…") pass through,
 * and later updates show at once: no count-up on a value that ticks live.
 */
export function useCountUp(text: string): string {
  const reduced = useReducedMotion();
  const played = useRef(false);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const match = NUM.exec(text);
    if (!match || played.current || reduced) {
      if (match) played.current = true;
      setShown(null);
      return;
    }
    played.current = true;
    const raw = match[0];
    const target = Number(raw.replace(/,/g, ""));
    if (!Number.isFinite(target) || target === 0) return;
    const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
    const grouped = raw.includes(",");
    const fmt = (n: number) => {
      const s = grouped
        ? n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
        : n.toFixed(decimals);
      return text.slice(0, match.index) + s + text.slice(match.index + raw.length);
    };
    const t0 = Date.now();
    let raf = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - t0) / 900);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(p < 1 ? fmt(target * eased) : null);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    setShown(fmt(0));
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      setShown(null);
    };
  }, [text, reduced]);
  return shown ?? text;
}

/** `useCountUp` as an element, for dropping inside an existing styled Text. */
export function CountUp({ text }: { text: string }) {
  return <>{useCountUp(text)}</>;
}
