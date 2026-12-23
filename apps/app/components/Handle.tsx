import { sampleAccount } from "@zinuk/sdk";
import { Text, View } from "react-native";

import { useHandle } from "../lib/names";
import { theme } from "../theme";

/**
 * A person, as text: a short address, or a sample account's name with a small
 * "sample" chip, so nobody takes it for a user. Sits inside any styled Text.
 * `night` is for dark panels and video.
 */
export function Handle({ wallet, night }: { wallet: string; night?: boolean }) {
  const handle = useHandle(wallet);
  const sample = sampleAccount(wallet);
  if (!sample) return <>{handle}</>;
  return (
    <>
      {sample.name} <SampleTag night={night} />
    </>
  );
}

/** The small "sample" chip, inside a line of text. */
export function SampleTag({ night }: { night?: boolean }) {
  return (
    <View style={{ backgroundColor: night ? "rgba(255,255,255,0.18)" : theme.colors.lilacSoft, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
      <Text style={{ color: night ? "#FFFFFF" : theme.colors.text, fontSize: 13, lineHeight: 17, fontWeight: "700", letterSpacing: 0 }}>sample</Text>
    </View>
  );
}
