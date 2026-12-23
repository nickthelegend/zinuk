/**
 * Titles, captions and summaries for a moment, written by Claude Haiku from
 * three frames of the clip and the creator's own note. Without a key every
 * call fails with "Setup required"; nothing is invented locally.
 */
import { anthropicKey, MODEL } from "./env.js";

export interface MomentText {
  title: string;
  caption: string;
  summary: string;
  tags: string[];
  ticker: string;
}

export const haikuReady = () => (anthropicKey() ? null : "Setup required: ANTHROPIC_API_KEY (Claude Haiku writes titles and captions).");

const TOOL = {
  name: "write_moment",
  description: "Write the text that goes with a short video moment on Zinuk.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "3 to 7 words, plain, no hashtags, no emoji." },
      caption: { type: "string", description: "One sentence the creator could have written, first person, at most 140 characters." },
      summary: { type: "string", description: "One factual sentence describing what is visible in the frames, for screen readers and search." },
      tags: { type: "array", items: { type: "string" }, maxItems: 4, description: "Lowercase single words." },
      ticker: { type: "string", description: "A 3 to 6 letter uppercase ticker for this moment's coin, from the subject (A-Z only)." },
    },
    required: ["title", "caption", "summary", "tags", "ticker"],
  },
};

export async function writeMoment(frames: string[], note: string, seconds: number): Promise<MomentText> {
  const key = anthropicKey();
  if (!key) throw new Error(haikuReady()!);
  const images = frames.slice(0, 3).map((d) => {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(d);
    if (!m) throw new Error("frames must be data:image/jpeg|png|webp;base64 URLs");
    return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
  });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 600,
      system:
        "You write the title, caption and summary for a short video moment someone just recorded. Only describe what the frames and the note show; never invent names, places or events. Keep it warm and plain.",
      tools: [TOOL],
      tool_choice: { type: "tool", name: TOOL.name },
      messages: [
        {
          role: "user",
          content: [
            ...images,
            { type: "text", text: `Three frames from a ${Math.round(seconds)}-second clip, in order.${note ? ` The creator's note: "${note.slice(0, 300)}"` : " The creator left no note."}` },
          ],
        },
      ],
    }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Claude answered ${r.status}: ${j?.error?.message ?? "no detail"}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const use = (j.content ?? []).find((c: any) => c.type === "tool_use");
  if (!use) throw new Error("Claude did not return the moment text.");
  const t = use.input as MomentText;
  t.ticker = (t.ticker ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "MOMENT";
  return t;
}
