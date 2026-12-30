#!/usr/bin/env bash
# One command for judges: contract tests, SDK tests, typechecks, and every
# transaction hash in the docs checked on Horizon testnet.
#   bash scripts/verify.sh            # everything
#   SKIP_CONTRACTS=1 bash scripts/verify.sh   # skip the Rust build (needs ~1.5 GB disk)
set -euo pipefail
cd "$(dirname "$0")/.."
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

if [ "${SKIP_CONTRACTS:-0}" != "1" ]; then
  step "Soroban contract tests (cargo test)"
  (cd contracts && CARGO_TARGET_DIR="$PWD/target" cargo test -j 2 2>&1 | grep -E "^test result|running [0-9]+ tests|FAILED|panicked" )
fi

step "SDK unit tests (vitest)"
pnpm --filter @zinuk/sdk test

step "MCP server tests (real MCP client, live testnet reads)"
pnpm --filter @zinuk/mcp test

step "What the page shows at every moment of a launch (vitest)"
pnpm --filter @zinuk/web test

step "Typecheck SDK, MCP, API, web app and phone app"
pnpm --filter @zinuk/sdk typecheck
(cd packages/mcp && npx tsc --noEmit -p .)
(cd apps/api && npx tsc --noEmit -p .)
(cd apps/web && npx tsc --noEmit -p .)
(cd apps/app && npx tsc --noEmit -p .)

step "Every line of code linked in the docs is still that function"
node scripts/check-lines.mjs README.md docs/ATTACKS.md

step "Every transaction linked in the docs, checked on Horizon testnet"
node scripts/check-txs.mjs README.md TESTING.md JUDGES.md docs/TESTNET.md docs/LAUNCHPAD.md docs/ATTACKS.md

step "Deployed contracts answer on testnet"
(cd packages/sdk && npx tsx --conditions=source scripts/check-contracts.ts)

printf '\n\033[1;32mAll checks passed.\033[0m\n'
