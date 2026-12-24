import { describe, expect, it } from "vitest";
import type { Signer } from "@zinuk/sdk";
import { Opener, type Sealed } from "./sealed";

const signer = {} as Signer;
/** A sealed bid that may be opened from second 100 to second 200, and what was done to it. */
function bid(over: Partial<Sealed> = {}) {
  const did = { asked: 0, sent: 0, open: false };
  const job: Sealed = {
    path: "/app/launch/7",
    window: async () => (did.asked++, { from: 100, until: 200 }),
    state: async () => (did.open ? "open" : "sealed"),
    send: async () => { did.sent++; did.open = true; },
    ...over,
  };
  return { job, did };
}

describe("a sealed bid opens on whatever page you are", () => {
  it("waits for the end of bidding, opens once, and says so", async () => {
    const said: string[] = [], { job, did } = bid(), o = new Opener((what) => said.push(what));
    await o.look([job], signer, "/app/trade", 99);
    expect(did.sent).toBe(0);
    await o.look([job], signer, "/app/trade", 101);
    await o.look([job], signer, "/app/trade", 106);
    expect(did).toEqual({ asked: 1, sent: 1, open: true });
    expect(said).toEqual(["open"]);
  });
  it("leaves it to the bid's own page while you are there", async () => {
    const { job, did } = bid(), o = new Opener(() => {});
    await o.look([job], signer, job.path, 150);
    expect(did.sent).toBe(0);
  });
  it("still opens it when you come back late, and never after the window", async () => {
    const back = bid(), late = bid(), o = new Opener(() => {});
    await o.look([back.job, { ...late.job, path: "/app/launch/8", window: async () => ({ from: 0, until: 100 }) }], signer, "/app", 190);
    expect(back.did.sent).toBe(1);
    expect(late.did.sent).toBe(0);
  });
  it("tries again after a refusal, and says when that takes long", async () => {
    let fail = true;
    const said: string[] = [], { job, did } = bid();
    const flaky = { ...job, send: async (s: Signer) => { if (fail) throw new Error("testnet"); return job.send(s); } };
    const o = new Opener((what) => said.push(what));
    await o.look([flaky], signer, "/app", 101);
    expect(said).toEqual([]);
    await o.look([flaky], signer, "/app", 113);
    expect(said).toEqual(["again"]);
    fail = false;
    await o.look([flaky], signer, "/app", 118);
    expect(did.sent).toBe(1);
    expect(said).toEqual(["again", "open"]);
  });
  it("says nothing when the server was faster, and leaves the bid alone from then on", async () => {
    const said: string[] = [], { job, did } = bid({ send: async () => null }), o = new Opener((what) => said.push(what));
    const look = (now: number) => o.look([{ ...job, state: async () => (did.asked++, "sealed") }], signer, "/app", now);
    await look(108);
    await look(113);
    expect(said).toEqual([]);
    expect(did.asked).toBe(2); // its window once, its state once
  });
  it("doesn't send a bid that never reached the chain", async () => {
    const { job, did } = bid({ state: async () => "none" }), o = new Opener(() => {});
    await o.look([job], signer, "/app", 150);
    expect(did.sent).toBe(0);
  });
});
