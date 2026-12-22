import { listName, useHandle } from "../lib/names";

/**
 * A person, as text: their chosen name, or their short address until one
 * exists. Renders a bare string so it can sit inside any styled Text.
 */
export function Handle({ wallet, short }: { wallet: string; short?: boolean }) {
  const full = useHandle(wallet);
  return <>{short ? listName(wallet) : full}</>;
}
