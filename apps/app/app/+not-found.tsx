import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, Placeholder } from "../components/kit";
import { theme } from "../theme";

/**
 * Any address the app does not have.
 *
 * Without this file expo-router renders its developer screen — "Unmatched
 * Route" and a link to a sitemap of every route in the project — which is a
 * tool for building the app, not something anyone using it should meet.
 */
export default function NotFound() {
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <Placeholder
        art="lostCompass"
        title="Nothing here"
        action={<Button label="Go home" onPress={() => router.replace("/(tabs)/social" as never)} />}
      />
    </SafeAreaView>
  );
}
