/**
 * @stellar/stellar-sdk (and the repo SDK's atproto helpers) read the global
 * `Buffer`, and the browser has none. Installed at the very top of the root
 * layout, before anything that imports the Stellar client.
 */
import { Buffer } from "buffer";

const scope = globalThis as { Buffer?: unknown; global?: unknown };
if (typeof scope.Buffer === "undefined") scope.Buffer = Buffer;
if (typeof scope.global === "undefined") scope.global = globalThis;

export {};
