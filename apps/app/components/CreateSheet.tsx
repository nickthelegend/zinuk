import { useEffect, useState } from "react";
import Svg, { Circle, Path } from "react-native-svg";
import styled from "styled-components/native";

import { BottomSheet } from "./BottomSheet";
import { Enter } from "./Motion";
import { Tappable } from "./Press";
import { Caption, Chevron, Col, Label } from "./kit";
import { theme } from "../theme";

/**
 * What the + button opens: post a photo or clip (which launches its coin),
 * start a raise on the launchpad, tip a Bluesky account, or send USDC home
 * with a link.
 *
 * A post hands off to the launch screen; the other three open their own
 * screens. A sheet rather than a
 * screen because this is a decision, not a task: the feed stays visible behind
 * the scrim, and a wrong tap costs a flick down rather than a navigation back.
 *
 * ## There is no text-only post any more
 *
 * It was a third option: words to the feed, no coin. The feed now shows posts
 * that are markets and nothing else, so a text post published from here
 * landed nowhere a reader could see — the button succeeded and the post
 * vanished. Offering it would be offering a way to lose what you wrote.
 * Conversation happens where it is read: in a post's replies.
 */
export function CreateSheet({
  visible,
  onClose,
  onLaunch,
}: {
  visible: boolean;
  onClose: () => void;
  /** Hand off to the launch screen with the chosen format. */
  onLaunch: (format: "post" | "raise" | "creators" | "send") => void;
}) {
  // Each opening re-runs the options' entrance as the sheet rises.
  const [opens, setOpens] = useState(0);
  useEffect(() => {
    if (visible) setOpens((n) => n + 1);
  }, [visible]);
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Body_>
        <Option
          key={`0-${opens}`}
          index={0}
          icon={<CoinIcon />}
          title="Post a photo or clip"
          blurb="It becomes its own coin contract, opening with a sealed-bid auction."
          accent
          onPress={() => {
            onClose();
            onLaunch("post");
          }}
        />
        <Option
          key={`1-${opens}`}
          index={1}
          icon={<RaiseIcon />}
          title="Start a raise"
          blurb="Sell a SAFT with a sealed private round and a drand lottery. Holders can veto each milestone."
          onPress={() => {
            onClose();
            onLaunch("raise");
          }}
        />
        <Option
          key={`2-${opens}`}
          index={2}
          icon={<TipIcon />}
          title="Tip a creator"
          blurb="USDC to any Bluesky account. It waits on chain until they prove the account is theirs."
          onPress={() => {
            onClose();
            onLaunch("creators");
          }}
        />
        <Option
          key={`3-${opens}`}
          index={3}
          icon={<SendIcon />}
          title="Send money home"
          blurb="Put USDC on a post and share a link. They claim it with a passkey, no app needed."
          onPress={() => {
            onClose();
            onLaunch("send");
          }}
        />
      </Body_>
    </BottomSheet>
  );
}

function Option({
  icon,
  title,
  blurb,
  onPress,
  accent = false,
  index,
}: {
  icon: React.ReactNode;
  title: string;
  blurb: string;
  onPress: () => void;
  /** The one that is Juno's actual claim, marked in lime. */
  accent?: boolean;
  index: number;
}) {
  return (
    <Enter index={index}>
    <Tappable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${blurb}`}>
      <OptionRow>
        <Disc $accent={accent}>{icon}</Disc>
        <Col gap={3} style={{ flex: 1 }}>
          <Label style={{ fontWeight: "700", fontSize: theme.type.body.size }}>{title}</Label>
          <Caption>{blurb}</Caption>
        </Col>
        <Chevron />
      </OptionRow>
    </Tappable>
    </Enter>
  );
}

/* Icons inline, at the kit's stroke weight, rather than a font for three glyphs. */

function CoinIcon() {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8.6} stroke={theme.colors.onLime} strokeWidth={1.9} />
      <Path
        d="M7.5 14.5 10.5 11l2.4 2.2L16.6 9"
        stroke={theme.colors.onLime}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function RaiseIcon() {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path d="M4 19.5h16M7 16V11M12 16V7M17 16v-6" stroke={theme.colors.text} strokeWidth={1.9} strokeLinecap="round" />
      <Path d="m9.5 6.5 2.5-2.5 2.5 2.5" stroke={theme.colors.text} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function TipIcon() {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"
        stroke={theme.colors.text}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SendIcon() {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path d="M20 4 10.5 13.5M20 4l-6 16-3.5-6.5L4 10z" stroke={theme.colors.text} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const Body_ = styled.View`
  padding-horizontal: ${(p) => p.theme.space(4)}px;
  padding-top: ${(p) => p.theme.space(1)}px;
  gap: ${(p) => p.theme.space(2)}px;
`;

const OptionRow = styled.View`
  flex-direction: row;
  align-items: center;
  gap: ${(p) => p.theme.space(3)}px;
  padding: ${(p) => p.theme.space(3)}px;
  border-radius: ${(p) => p.theme.radius.lg}px;
  background-color: ${(p) => p.theme.colors.surfaceAlt};
`;

const Disc = styled.View<{ $accent: boolean }>`
  width: 44px;
  height: 44px;
  border-radius: ${(p) => p.theme.radius.md}px;
  align-items: center;
  justify-content: center;
  background-color: ${(p) => (p.$accent ? p.theme.colors.lime : p.theme.colors.surface)};
`;
