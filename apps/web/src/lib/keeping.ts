/**
 * When may somebody who sealed a bid close the tab? Only once the server holds
 * exactly the text this browser locked, which its hash proves. A server that is
 * slow is not one that is asleep: after a text went out without an answer the
 * page asks the quick question first ("which text do you hold?"), and sends the
 * same text again only when that says it never arrived.
 */

/** What the server says: the hash of the text it holds for this bid, and whether it could open it if the bell rang now. */
export interface Held { kept: string | null; ready: boolean }
/**
 * asking: not clear yet. kept: the server has it and could open it, the tab may
 * close. asleep: it left two quick questions in a row without an answer. unable:
 * it answers, but doesn't take the bid, or drand is late. In the last two only
 * this browser can open the bid.
 */
export type Keeping = "asking" | "kept" | "asleep" | "unable";
export interface Hands {
  /** Locks the bid until the bell, and writes the hash of that text down before anything is sent. */
  lock(): Promise<{ text: string; hash: string }>;
  send(text: string): Promise<Held>;
  ask(): Promise<Held>;
  /** Seconds until the bell. */
  left(): number;
  wait(ms: number): Promise<unknown>;
  say(state: Keeping): void;
  /** True once nobody is looking any more. */
  off(): boolean;
}
/** Refused in our server's own words. Everything else, a proxy's error page too, is no answer. */
export const answered = (e: unknown) => !!(e as { answered?: boolean }).answered;

/** How often the quick question is asked, three seconds apart, before a text that got no answer goes out again. */
const LOOKS = 4;

/** Keeps a bid in the server's hands until the bell. `hash`: the text this browser has already locked for this very bid, before a reload. */
export async function keepIt(h: Hands, hash: string | null) {
  let text: string | null = null, silent = 0, refused = 0, looks = 0, slow = 0;
  for (let left; !h.off() && (left = h.left()) > 1; ) {
    const near = left < 180, pause = (ms: number) => h.wait(Math.min(ms, near ? 12_000 : 60_000));
    const isKept = (held: Held) => {
      silent = refused = looks = slow = 0;
      h.say(held.ready ? "kept" : "unable");
      // Near the bell it asks often, a day before it now and then.
      return h.wait(!held.ready ? 3000 : near ? 8000 : 60_000);
    };
    /** One refusal is not yet news. The second one is. */
    const isRefused = () => {
      if (++refused > 1) h.say("unable");
      return pause(1500 * 2 ** refused);
    };

    if (hash) {
      let held: Held;
      try {
        held = await h.ask();
      } catch (e) {
        if (h.off()) return;
        if (answered(e)) { silent = 0; await isRefused(); continue; }
        if (++silent > 1) h.say("asleep");
        await pause(1500 * 2 ** silent);
        continue;
      }
      if (h.off()) return;
      silent = 0;
      if (held.kept === hash) { await isKept(held); continue; }
      // It answers, so it isn't asleep, but this text isn't there, or not yet.
      if (refused < 2) h.say("asking");
      if (looks > 0) { looks--; await pause(near ? 3000 : 3000 * 2 ** slow); continue; }
    }
    try {
      if (!text) ({ text, hash } = await h.lock());
      if (h.off()) return;
      const held = await h.send(text);
      if (h.off()) return;
      if (held.kept === hash) await isKept(held);
      else await isRefused();
    } catch (e) {
      if (h.off()) return;
      if (answered(e)) { await isRefused(); continue; }
      // It took its time and said nothing: it may still be at it. A line that broke at once is tried again sooner.
      if (left - h.left() > 5) { looks = LOOKS; slow++; }
      await pause(1500);
    }
  }
}
