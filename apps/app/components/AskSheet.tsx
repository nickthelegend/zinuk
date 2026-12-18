import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import styled from "styled-components/native";

import { BottomSheet } from "./BottomSheet";
import { Body, Button, Caption, Chevron, Title } from "./kit";
import { Object3D } from "./art3d";
import { Tappable } from "./Press";
import { juno } from "../lib/api";
import { theme } from "../theme";
import { Landed } from "./Motion";

const SUGGESTED = ["Explain this coin", "How did the opening clear?", "Floor vs. spot price?", "Who holds the most?"];

type AiAnswer = { answer: string; reads: { label: string; value: string }[]; ms: number };

/**
 * Juno AI on a coin (from Juno's Avalanche edition): ask in plain words;
 * Claude Haiku answers on Juno's API from live Stellar testnet reads of this
 * coin's contract (apps/api/src/ask.ts), and each read shows as a chip. It
 * explains; it cannot sign or trade. Without ANTHROPIC_API_KEY the API answers
 * "Setup required" and so does this sheet.
 */
export function AskSheet({ visible, onClose, coin, symbol }: { visible: boolean; onClose: () => void; coin: string; symbol: string }) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AiAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setAnswer(null);
    setError(null);
    setQuestion("");
  }, [visible, coin]);

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || busy) return;
    setQuestion(text);
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      const t0 = Date.now();
      const out = await juno.ask(coin, text);
      setAnswer({ ...out, ms: Date.now() - t0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Juno AI did not answer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Sheet>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Object3D art={error && /setup required/i.test(error) ? "setupPlug" : "pencilSparkle"} alt="" size={52} float={busy} />
          <Title style={{ flexShrink: 1 }}>Ask about ${symbol}</Title>
        </View>
        <Chips>
          {SUGGESTED.map((s) => (
            <Tappable key={s} onPress={() => void ask(s)} to={0.96} disabled={busy}>
              <Chip $on={question === s} accessibilityRole="button" accessibilityLabel={s}>
                <ChipText $on={question === s}>{s}</ChipText>
              </Chip>
            </Tappable>
          ))}
        </Chips>
        <Input
          value={question}
          onChangeText={setQuestion}
          placeholder="Or ask your own question"
          placeholderTextColor={theme.colors.faint}
          onSubmitEditing={() => void ask(question)}
          returnKeyType="send"
          maxLength={400}
          accessibilityLabel="Question for Juno AI"
        />
        <Button label={busy ? "Reading Stellar testnet…" : "Ask Juno AI"} variant="lime" loading={busy} disabled={!question.trim()} onPress={() => void ask(question)} />

        {answer ? (
          <Landed key={answer.answer}>
          <Answer>
            {answer.reads.length ? (
              <Chips>
                {answer.reads.map((t, i) => (
                  <ToolChip key={`${t.label}-${i}`}>
                    <ToolText numberOfLines={1}>
                      {t.label}: {t.value}
                    </ToolText>
                  </ToolChip>
                ))}
              </Chips>
            ) : null}
            <Body>{answer.answer}</Body>
            <Caption>
              Claude Haiku · {(answer.ms / 1000).toFixed(1)} s · read-only, live reads
            </Caption>
          </Answer>
          </Landed>
        ) : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </Sheet>
    </BottomSheet>
  );
}

/** The entry on a coin page: an ink row that opens the sheet. */
export function AskRow({ onOpen }: { onOpen: () => void }) {
  return (
    <Tappable onPress={onOpen} to={0.98}>
      <BagRow accessibilityRole="button" accessibilityLabel="Ask Juno AI">
        <BagLock>
          <Svg width={16} height={16} viewBox="0 0 24 24">
            <Path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2z" fill={theme.colors.lime} />
          </Svg>
        </BagLock>
        <View style={{ flex: 1, minWidth: 0 }}>
          <BagTitle>Ask Juno AI</BagTitle>
          <BagCaption numberOfLines={2}>How the opening cleared, where the floor sits, who holds it. Read live from Stellar testnet.</BagCaption>
        </View>
        <Chevron color={theme.colors.lime} />
      </BagRow>
    </Tappable>
  );
}

const BagRow = styled.View`
  flex-direction: row;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
  padding: 14px;
  border-radius: ${(p) => p.theme.radius.md}px;
  background-color: ${(p) => p.theme.colors.ink};
`;
const BagLock = styled.View`
  width: 36px;
  height: 36px;
  border-radius: 18px;
  align-items: center;
  justify-content: center;
  background-color: rgba(214, 255, 61, 0.12);
`;
const BagTitle = styled.Text`
  font-size: ${(p) => p.theme.type.label.size}px;
  font-weight: 800;
  color: ${(p) => p.theme.colors.onInk};
`;
const BagCaption = styled.Text`
  margin-top: 2px;
  font-size: ${(p) => p.theme.type.caption.size}px;
  line-height: 16px;
  color: rgba(243, 247, 238, 0.68);
`;

const Sheet = styled.View`
  gap: ${(p) => p.theme.space(3)}px;
  padding: ${(p) => p.theme.space(2)}px ${(p) => p.theme.space(5)}px ${(p) => p.theme.space(8)}px;
`;

const Chips = styled.View`
  flex-direction: row;
  flex-wrap: wrap;
  gap: 8px;
`;

const Chip = styled.View<{ $on?: boolean }>`
  padding: 8px 12px;
  border-radius: 999px;
  border-width: 1px;
  border-color: ${(p) => (p.$on ? p.theme.colors.ink : p.theme.colors.line)};
  background-color: ${(p) => (p.$on ? p.theme.colors.ink : p.theme.colors.surface)};
`;

const ChipText = styled.Text<{ $on?: boolean }>`
  font-size: ${(p) => p.theme.type.caption.size}px;
  font-weight: 700;
  color: ${(p) => (p.$on ? p.theme.colors.lime : p.theme.colors.text)};
`;

const ToolChip = styled.View`
  max-width: 100%;
  padding: 4px 10px;
  border-radius: 999px;
  background-color: ${(p) => p.theme.colors.surfaceAlt};
`;

const ToolText = styled.Text`
  font-size: ${(p) => p.theme.type.caption.size}px;
  font-weight: 600;
  color: ${(p) => p.theme.colors.muted};
`;

const Input = styled(TextInput)`
  height: 48px;
  padding-horizontal: 14px;
  border-radius: 14px;
  font-size: 16px;
  color: ${(p) => p.theme.colors.text};
  background-color: ${(p) => p.theme.colors.surfaceAlt};
`;

const Answer = styled.View`
  gap: 10px;
  padding: 14px;
  border-radius: ${(p) => p.theme.radius.md}px;
  background-color: ${(p) => p.theme.colors.surface};
  border-width: 1px;
  border-color: ${(p) => p.theme.colors.line};
`;

const ErrorText = styled.Text`
  font-size: ${(p) => p.theme.type.label.size}px;
  color: ${(p) => p.theme.colors.neg};
`;
