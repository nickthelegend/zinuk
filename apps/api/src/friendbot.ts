/** Test XLM for our own accounts. */
import { Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { balances, friendbot, TESTNET } from "@zinuk/sdk";

/** Under this much an account is filled up again. */
const LOW = 500;
/** Friendbot fills an account once. After that a new one is made, filled, and merged into ours. */
export async function fillUp(address: string): Promise<void> {
  const b = await balances(address);
  if (!b.exists) return void (await friendbot(address));
  if (Number(b.xlm) >= LOW) return;
  const cup = Keypair.random(), horizon = new Horizon.Server(TESTNET.horizonUrl);
  await friendbot(cup.publicKey());
  const tx = new TransactionBuilder(await horizon.loadAccount(cup.publicKey()), { fee: "10000", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.accountMerge({ destination: address })).setTimeout(60).build();
  tx.sign(cup);
  await horizon.submitTransaction(tx);
}
