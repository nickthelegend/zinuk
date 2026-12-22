import { isTestRaise, raiseFee, tooDear } from "@juno/sdk";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { SampleTag } from "../components/Handle";
import { Button, Placeholder, Progress, Skeleton } from "../components/kit";
import { Card, CardTitle, Field, Notice, Scene, SenderStatus, SubScreen, Tiles, useSender } from "../components/Money";
import { Tappable } from "../components/Press";
import { buildNewRaise, isSampleRaise, loadRaises, RAISE_LABEL, raised, raiseName, usdcOf, type Raise } from "../lib/extras";
import { useApi } from "../lib/useApi";
import { useWallet } from "../lib/wallet";
import { theme } from "../theme";
import { Enter } from "../components/Motion";

/**
 * Launchpad: every raise on the launchpad contract, newest first, and a form
 * to start one. A raise sells a SAFT (a Stellar asset frozen by its own auth
 * flags) through a sealed private round and a drand-shuffled public sale;
 * the money then unlocks milestone by milestone, and holders can veto each.
 *
 * Read live from `contracts/raise` on Stellar testnet (from apps/web
 * Launchpad.tsx, redrawn in the app's own cards).
 */
export default function RaisesScreen() {
  const router = useRouter();
  const wallet = useWallet();
  const raises = useApi(loadRaises, [], { pollMs: 20_000 });
  // Known before the form opens, not after it is filled in.
  const dear = useApi(() => tooDear(raiseFee), [], { pollMs: 120_000 });
  const [open, setOpen] = useState(false);
  const [tests, setTests] = useState(false);
  const hidden = (raises.data ?? []).filter((r) => isTestRaise(r.params.name)).length;
  const shown = (raises.data ?? []).filter((r) => tests || !isTestRaise(r.params.name));

  return (
    <SubScreen title="Launchpad" refreshing={raises.refreshing} onRefresh={raises.refresh} right={<Button label={open ? "Close" : dear.data ? "Too costly" : "New raise"} variant={open ? "quiet" : "ink"} disabled={!open && !!dear.data} onPress={() => setOpen(!open)} style={{ paddingHorizontal: 18 }} />}>
      <Scene art="rocketRest" title="Backers can veto" chip="Testnet" />

      {open ? <NewRaise onDone={(id) => { setOpen(false); raises.refresh(); router.push(`/raise/${id}` as never); }} founder={wallet.address} /> : null}

      {raises.error && !raises.data ? (
        <Notice tone={/setup required/i.test(raises.error) ? "setup" : "error"}>{raises.error}</Notice>
      ) : !raises.data ? (
        <>
          <Skeleton h={160} />
          <Skeleton h={160} />
        </>
      ) : shown.length === 0 ? (
        <Card>
          <Placeholder art="empty" title="No raises yet" />
        </Card>
      ) : (
        shown.map((r, i) => (
          <Enter key={r.id} index={i}>
            <RaiseCard r={r} onPress={() => router.push(`/raise/${r.id}` as never)} />
          </Enter>
        ))
      )}
      {hidden > 0 ? <Button label={tests ? "Hide test raises" : `Show ${hidden} test raises`} variant="quiet" onPress={() => setTests(!tests)} /> : null}
    </SubScreen>
  );
}

function RaiseCard({ r, onPress }: { r: Raise; onPress: () => void }) {
  const total = raised(r) || r.private_committed + r.public_demand;
  const cap = usdcOf(r.params.hard_cap);
  return (
    <Tappable onPress={onPress} to={0.98} accessibilityRole="link" accessibilityLabel={`${r.params.name}, raise ${r.id}. Open it.`}>
      <Card>
        <View style={s.cardTop}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <CardTitle>{raiseName(r.params.name)}</CardTitle>
            <Text style={s.meta}>
              {r.investors} {r.investors === 1 ? "backer" : "backers"} {isSampleRaise(r.params.name) ? <SampleTag /> : null}
            </Text>
          </View>
          <View style={[s.status, r.status === 4 ? s.statusPos : r.status >= 2 ? s.statusNeg : r.status === 1 ? s.statusLime : null]}>
            <Text style={[s.statusText, r.status === 0 ? { color: theme.colors.lime } : null]}>{RAISE_LABEL[r.status]}</Text>
          </View>
        </View>
        <Progress pct={cap > 0 ? Math.min(100, (usdcOf(total) / cap) * 100) : 0} />
        <Tiles
          items={[
            { label: r.status === 2 || r.status === 3 ? "Refunded" : raised(r) ? "Raised" : "In", value: `${usdcOf(total).toFixed(2).replace(/\.00$/, "")} USDC`, on: raised(r) > 0n },
            { label: "Minimum", value: `${usdcOf(r.params.soft_cap).toFixed(0)} USDC` },
          ]}
        />
      </Card>
    </Tappable>
  );
}

function NewRaise({ founder, onDone }: { founder: string | null; onDone: (id: number) => void }) {
  const sender = useSender();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [allow, setAllow] = useState("");
  const list = allow.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const badList = list.some((a) => !/^G[A-Z2-7]{55}$/.test(a));
  const ok = !!name.trim() && /^[A-Z0-9]{1,12}$/.test(code) && !badList;

  async function go() {
    let built: ReturnType<typeof buildNewRaise> | null = null;
    await sender.run(
      "Starting the raise",
      () => {
        if (!founder) throw new Error("Sign in to continue.");
        built = buildNewRaise({ founder, name: name.trim(), code, allowlist: list });
        return built.steps;
      },
      () => {
        if (built?.out.id) onDone(built.out.id);
      },
    );
  }

  return (
    <Card lime>
      <CardTitle>New raise</CardTitle>
      <Notice tone="setup">Test timings: minutes.</Notice>
      <Field label="Project name" value={name} onChange={(v) => setName(v.slice(0, 40))} autoCapitalize="sentences" testID="raise-name" />
      <Field label="Token code" value={code} onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))} mono autoCapitalize="characters" testID="raise-code" />
      <Field label="Private round (optional)" value={allow} onChange={setAllow} mono multiline placeholder="G…" />
      {badList ? <Notice tone="error">Stellar G… addresses only.</Notice> : null}
      <Tiles
        items={[
          { label: "Price", value: "0.01" },
          { label: "Target", value: "20–40" },
          { label: "Refund bonus", value: "2 USDC" },
        ]}
      />
      <SenderStatus sender={sender} labels={["SAFT issued", "Raise opened"]} />
      <Button label={sender.busy ? "Starting…" : "Issue SAFT and open the raise"} loading={!!sender.busy} disabled={!ok || !!sender.busy} onPress={() => void go()} tall />
    </Card>
  );
}

const s = StyleSheet.create({
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  meta: { color: theme.colors.muted, fontSize: theme.type.caption.size, fontWeight: "600", marginTop: 2 },
  status: { backgroundColor: theme.colors.ink, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  statusPos: { backgroundColor: theme.colors.posSoft },
  statusNeg: { backgroundColor: theme.colors.negSoft },
  statusLime: { backgroundColor: theme.colors.lime },
  statusText: { color: theme.colors.text, fontSize: theme.type.caption.size, fontWeight: "800" },
});

