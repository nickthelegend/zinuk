import { describe, expect, it } from "vitest";
import { keepIt, type Held, type Keeping } from "./keeping";

const no = () => Promise.reject(new Error("no answer"));
/**
 * A page that hands a bid over 50 seconds before the bell, on a clock of its
 * own, to a server that has the text `takes` seconds after it was sent. The page
 * gives up waiting for that after 12, as in api.ts.
 */
function play(o: { takes?: number; hash?: string | null; holds?: string; ask?: (now: number, held: Held) => Promise<Held>; send?: () => Promise<Held>; until?: number } = {}) {
  let now = 0, locks = 0;
  const said: [number, Keeping][] = [], sent: string[] = [], asked: number[] = [], comes: [number, string][] = o.holds ? [[0, o.holds]] : [];
  const held = (): Held => ({ kept: comes.filter(([at]) => at <= now).at(-1)?.[1] ?? null, ready: true });
  const over = keepIt({
    lock: async () => ({ text: `text ${++locks}`, hash: `hash ${locks}` }),
    send: async (text) => {
      sent.push(text);
      if (o.send) return o.send();
      const takes = o.takes ?? 1;
      comes.push([now + takes, text.replace("text", "hash")]);
      now += Math.min(takes, 12);
      return takes > 12 ? no() : held();
    },
    ask: async () => { asked.push(now); return o.ask ? o.ask(now, held()) : held(); },
    left: () => 50 - now,
    wait: async (ms) => { now += ms / 1000; },
    say: (s) => { if (said.at(-1)?.[1] !== s) said.push([now, s]); },
    off: () => now > (o.until ?? 49),
  }, o.hash ?? null);
  return over.then(() => ({ said, states: said.map(([, s]) => s), sent, asked, locks }));
}

describe("may the tab close?", () => {
  it("yes as soon as the server names the text that was sent", async () => {
    const p = await play();
    expect(p.states).toEqual(["kept"]);
    expect(p.sent).toEqual(["text 1"]);
  });
  it("a server that takes 20 seconds is never called asleep, and the line is right soon after", async () => {
    const p = await play({ takes: 20 });
    expect(p.states).toEqual(["asking", "kept"]);
    expect(p.said.at(-1)![0]).toBeGreaterThanOrEqual(20);
    expect(p.said.at(-1)![0]).toBeLessThan(24);
    expect(p.sent).toEqual(["text 1"]);
  });
  it("another text of the same wallet doesn't count, and the right one replaces it", async () => {
    const p = await play({ holds: "hash of an older bid", takes: 20 });
    expect(p.states).toEqual(["asking", "kept"]);
    expect(p.said.at(-1)![0]).toBeGreaterThanOrEqual(20);
    const never = await play({ ask: async () => ({ kept: "hash of an older bid", ready: true }), send: async () => ({ kept: "hash of an older bid", ready: true }) });
    expect(never.states).not.toContain("kept");
  });
  it("sends the same text again when the first one got lost", async () => {
    let lost = true;
    const p = await play({ send: () => (lost ? ((lost = false), no()) : Promise.resolve({ kept: "hash 1", ready: true })), ask: async (_, h) => (lost ? h : { kept: null, ready: true }), until: 10 });
    expect(p.locks).toBe(1);
    expect(new Set(p.sent)).toEqual(new Set(["text 1"]));
    expect(p.sent.length).toBeGreaterThan(1);
    expect(p.states).toContain("kept");
  });
  it("after a reload it asks first, and sends nothing if the text is there", async () => {
    const there = await play({ hash: "hash of before", holds: "hash of before" });
    expect(there.states).toEqual(["kept"]);
    expect(there.sent).toEqual([]);
    const gone = await play({ hash: "hash of before" });
    expect(gone.asked[0]).toBe(0);
    expect(gone.states).toEqual(["asking", "kept"]);
    expect(gone.sent).toEqual(["text 1"]);
  });
  it("is asleep only when two quick questions in a row get no answer", async () => {
    let n = 0;
    const patchy = await play({ hash: "hash of before", ask: async () => (++n % 2 ? no() : { kept: null, ready: true }), send: no });
    expect(patchy.states).toEqual(["asking"]);
    const silent = await play({ ask: no, send: no });
    expect(silent.states).toEqual(["asleep"]);
    expect(silent.asked.length).toBeGreaterThan(2);
  });
  it("takes the warning back when the server wakes up", async () => {
    const p = await play({ ask: (now, h) => (now > 10 && now < 25 ? no() : Promise.resolve(h)) });
    expect(p.states).toEqual(["kept", "asleep", "kept"]);
  });
  it("says it can't when the server refuses twice, not when it refuses once", async () => {
    const refusal = () => Promise.reject(Object.assign(new Error("This copy holds as many bids as it can open in time."), { answered: true }));
    expect((await play({ send: refusal })).states).toContain("unable");
    let once = true;
    const p = await play({ send: () => (once ? ((once = false), refusal()) : Promise.resolve({ kept: "hash 1", ready: true })), ask: async () => ({ kept: once ? null : "hash 1", ready: true }) });
    expect(p.states).toEqual(["kept"]);
  });
});
