import { useEffect, useState } from "react";
import styled from "styled-components/native";

import { BottomSheet } from "./BottomSheet";
import { Object3D } from "./art3d";
import { Button, Caption, Title } from "./kit";
import type { SignInBridge } from "../lib/wallet";

/**
 * Sign in: Zinuk makes a Stellar testnet wallet on this device.
 *
 * One tap makes a keypair here, asks friendbot for test XLM and buys test
 * USDC with 25 of it on the testnet DEX (a real path payment). The secret
 * stays on this device (browser storage on web, the secure store on a
 * phone). The wallet provider closes the sheet once the account exists, so
 * this component never has to know what the caller was trying to do.
 *
 * Each step is shown as it happens; a failure says what failed rather than
 * pretending the wallet is ready.
 */
export function SignInSheet({
  visible,
  onClose,
  bridge,
}: {
  visible: boolean;
  onClose: () => void;
  bridge: SignInBridge;
}) {
  const [busy, setBusy] = useState(false);
  const [stepText, setStepText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Start clean each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setError(null);
    setBusy(false);
    setStepText(null);
  }, [visible]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await bridge.create(setStepText);
    } catch (e) {
      setError(e instanceof Error ? `Wallet setup stopped: ${e.message}` : "Wallet setup stopped");
      setStepText(null);
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissable={!busy}>
      <Sheet>
        <Object3D art="wallet" alt="" size={168} eager style={{ alignSelf: "center" }} />
        <Title style={{ textAlign: "center" }}>Sign in to Zinuk</Title>
        <Button label={busy ? stepText ?? "Making your wallet…" : "Make my testnet wallet"} onPress={() => void create()} loading={busy} disabled={!!bridge.setup} tall />
        {stepText && busy ? <Caption>{stepText}</Caption> : null}

        {error ? <ErrorText>{error}</ErrorText> : bridge.setup ? <ErrorText>{bridge.setup}</ErrorText> : null}
        <Secured>Test money only. The key stays here.</Secured>
      </Sheet>
    </BottomSheet>
  );
}

const Sheet = styled.View`
  gap: ${(p) => p.theme.space(3)}px;
  padding: ${(p) => p.theme.space(2)}px ${(p) => p.theme.space(5)}px ${(p) => p.theme.space(8)}px;
`;

const ErrorText = styled.Text`
  font-size: ${(p) => p.theme.type.label.size}px;
  color: ${(p) => p.theme.colors.neg};
`;

const Secured = styled.Text`
  text-align: center;
  font-size: ${(p) => p.theme.type.caption.size}px;
  color: ${(p) => p.theme.colors.muted};
`;
