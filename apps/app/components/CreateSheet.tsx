import { useEffect, useState } from "react";
import styled from "styled-components/native";

import { BottomSheet } from "./BottomSheet";
import { Enter } from "./Motion";
import { Tappable } from "./Press";
import { Object3D, type ObjectArt } from "./art3d";
import { Chevron, Label } from "./kit";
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
          art="postCoin"
          title="Post a photo or clip"
          onPress={() => {
            onClose();
            onLaunch("post");
          }}
        />
        <Option
          key={`1-${opens}`}
          index={1}
          art="rocketRest"
          title="Start a raise"
          onPress={() => {
            onClose();
            onLaunch("raise");
          }}
        />
        <Option
          key={`2-${opens}`}
          index={2}
          art="tipJar"
          title="Tip a creator"
          onPress={() => {
            onClose();
            onLaunch("creators");
          }}
        />
        <Option
          key={`3-${opens}`}
          index={3}
          art="envelope"
          title="Send money home"
          onPress={() => {
            onClose();
            onLaunch("send");
          }}
        />
      </Body_>
    </BottomSheet>
  );
}

function Option({ art, title, onPress, index }: { art: ObjectArt; title: string; onPress: () => void; index: number }) {
  return (
    <Enter index={index}>
    <Tappable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}>
      <OptionRow>
        <Object3D art={art} alt="" size={60} eager />
        <Label style={{ flex: 1, fontWeight: "800", fontSize: theme.type.lead.size }}>{title}</Label>
        <Chevron />
      </OptionRow>
    </Tappable>
    </Enter>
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
  padding: ${(p) => p.theme.space(2)}px ${(p) => p.theme.space(4)}px ${(p) => p.theme.space(2)}px ${(p) => p.theme.space(3)}px;
  border-radius: ${(p) => p.theme.radius.lg}px;
  background-color: ${(p) => p.theme.colors.surfaceAlt};
`;
