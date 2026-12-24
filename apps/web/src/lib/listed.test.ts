import { describe, expect, it } from "vitest";
import { isListed } from "./listed";

const post = (id: string, waiting?: boolean) => ({ id, mediaHash: "00", coin: "C1", author: "G1", ticker: "LILY", waiting });

describe("whose lists show a clip", () => {
  it("leaves a stranger's clip out until somebody has looked at it", () => {
    expect(isListed({ moment: post("a", true), kind: "moment", sample: false }, [])).toBe(false);
    expect(isListed({ moment: post("a"), kind: "moment", sample: false }, [])).toBe(true);
  });
  it("shows it in the browser that posted it, and only that one", () => {
    expect(isListed({ moment: post("a", true), kind: "moment", sample: false }, ["b", "a"])).toBe(true);
    expect(isListed({ moment: post("a", true), kind: "moment", sample: false }, ["b"])).toBe(false);
  });
  it("leaves it out behind a practice name or a sample account too", () => {
    expect(isListed({ moment: post("a", true), kind: "practice", sample: true }, [])).toBe(false);
  });
  it("lists our samples and practice launches at once, also while our server is down", () => {
    expect(isListed({ moment: post("s"), kind: "moment", sample: true }, [])).toBe(true);
    expect(isListed({ moment: null, kind: "moment", sample: true }, [])).toBe(true);
    expect(isListed({ moment: null, kind: "practice", sample: true }, [])).toBe(true);
  });
  it("leaves out a launch that no post here belongs to", () => {
    expect(isListed({ moment: null, kind: "moment", sample: false }, [])).toBe(false);
  });
});
