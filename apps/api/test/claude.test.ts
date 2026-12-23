import { createServer } from "node:net";
import { expect, it } from "vitest";
import { askClaude } from "../src/claude.js";

/** A port that was free a moment ago: nothing listens there. */
const closedPort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => done(port));
  });
});

it("says that Claude isn't answering, not that testnet isn't", async () => {
  const url = `http://127.0.0.1:${await closedPort()}/`;
  await expect(askClaude({}, { key: "not-a-key", url })).rejects.toThrow("Claude isn't answering. Try again in a minute.");
});

it("stops waiting for an answer that never comes", async () => {
  const silent = createServer(() => undefined);
  const port = await new Promise<number>((done) => void silent.listen(0, "127.0.0.1", () => done((silent.address() as { port: number }).port)));
  await expect(askClaude({}, { key: "not-a-key", url: `http://127.0.0.1:${port}/`, ms: 300 })).rejects.toThrow("Claude isn't answering");
  silent.close();
});
