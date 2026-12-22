/**
 * The labelled samples a clean clone shows: accounts we run and the coins they
 * launched on testnet. Written by scripts/seed-samples.ts; the same data with
 * every transaction hash is in deployments/samples.json.
 */
import type { SampleAccount } from "./labels.js";

export const SAMPLES: { accounts: SampleAccount[]; coins: { slug: string; coin: string }[]; raises: number[] } = { accounts: [], coins: [], raises: [] };
