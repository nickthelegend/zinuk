/**
 * Takes one clip down, for good, while the server runs:
 *
 *   pnpm --filter @zinuk/api takedown <coin address | post id | clip address> "why"
 */
import { takeDown } from "./store.js";

const [what, ...why] = process.argv.slice(2);
if (!what) {
  console.error('Say which one: pnpm --filter @zinuk/api takedown <coin address | post id | clip address> "why"');
  process.exit(2);
}
try {
  const r = takeDown(what, why.join(" "));
  console.log(`Taken down: ${r.clip}`);
  console.log(`${r.files.length} file(s) deleted, ${r.posts.length} post(s) gone${r.posts.length ? `: ${r.posts.join(", ")}` : ""}. The same file is refused from now on.`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
