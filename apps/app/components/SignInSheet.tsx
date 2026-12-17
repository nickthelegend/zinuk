import { useEffect, useState } from "react";
import styled from "styled-components/native";

import { BottomSheet } from "./BottomSheet";
import { Object3D } from "./art3d";
import { Body, Button, Caption, Title } from "./kit";
import type { SignInBridge } from "../lib/wallet";
import { theme } from "../theme";

/**
 * Sign in: Juno makes a Stellar testnet wallet on this device.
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
        <TitleRow>
          <Title style={{ flexShrink: 1 }}>Sign in to Juno</Title>
          <Object3D art="wallet" alt="" size={64} float eager style={{ margin: "-8px 0" }} />
        </TitleRow>
        <Body muted>
          Juno makes you a Stellar testnet wallet. No seed phrase, nothing to install, and the key stays on this device.
        </Body>

        <Field>
          <Steps>
            <StepLine>1 · A new keypair, made on this device</StepLine>
            <StepLine>2 · Test XLM from Stellar's friendbot</StepLine>
            <StepLine>3 · Test USDC, bought with 25 XLM on the testnet DEX</StepLine>
          </Steps>
        </Field>
        <Button label={busy ? stepText ?? "Making your wallet…" : "Make my testnet wallet"} onPress={() => void create()} loading={busy} disabled={!!bridge.setup} tall />
        {stepText && busy ? <Caption>{stepText}</Caption> : null}

        {error ? <ErrorText>{error}</ErrorText> : bridge.setup ? <ErrorText>{bridge.setup}</ErrorText> : null}
        <Secured>Stellar testnet · test USDC, no real money · you approve every transaction</Secured>
      </Sheet>
    </BottomSheet>
  );
}

const Steps = styled.View`
  gap: 6px;
`;

const StepLine = styled.Text`
  font-size: ${(p) => p.theme.type.label.size}px;
  color: ${(p) => p.theme.colors.muted};
`;

const Sheet = styled.View`
  gap: ${(p) => p.theme.space(3)}px;
  padding: ${(p) => p.theme.space(2)}px ${(p) => p.theme.space(5)}px ${(p) => p.theme.space(8)}px;
`;

const TitleRow = styled.View`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: ${(p) => p.theme.space(3)}px;
`;

const Field = styled.View`
  padding-horizontal: ${(p) => p.theme.space(4)}px;
  padding-vertical: 14px;
  border-radius: ${(p) => p.theme.radius.md}px;
  background-color: ${(p) => p.theme.colors.surfaceAlt};
  border-width: ${(p) => p.theme.hairline}px;
  border-color: ${(p) => p.theme.colors.lineStrong};
`;

const ErrorText = styled.Text`
  font-size: ${(p) => p.theme.type.label.size}px;
  color: ${(p) => p.theme.colors.neg};
`;

const Secured = styled.Text`
  text-align: center;
  font-size: ${(p) => p.theme.type.caption.size}px;
  color: ${(p) => p.theme.colors.faint};
`;
