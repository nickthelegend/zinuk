/** Every "file.rs:123" link in the docs must point at the start of a function, so the line numbers can't drift unnoticed. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
let bad = 0, n = 0;
for (const doc of process.argv.slice(2)) {
  for (const [, link, line] of readFileSync(doc, "utf8").matchAll(/\]\(([\w./-]+)#L(\d+)\)/g)) {
    const path = join(dirname(doc), link);
    const text = existsSync(path) ? readFileSync(path, "utf8").split("\n")[Number(line) - 1] ?? "" : "";
    n++;
    if (/\b(fn|function)\s+\w+|^\s*(async\s+)?\w+(<\w+>)?\(/.test(text)) continue;
    bad++;
    console.error(`${doc}: ${path}#L${line} is not a function: ${JSON.stringify(text.trim().slice(0, 80))}`);
  }
}
console.log(`${n - bad}/${n} line links point at a function`);
process.exit(bad || !n ? 1 : 0);
