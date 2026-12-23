/** Contract error codes, mirrored from the Rust enums, so failures read as words. */
export const COIN_ERRORS: Record<number, string> = {
  1: "CommitClosed", 2: "DuplicateBid", 3: "TooManyBids", 4: "BadEscrow", 5: "RevealWindow", 6: "NoBid",
  7: "AlreadyRevealed", 8: "HashMismatch", 9: "BadBid", 10: "EscrowTooSmall", 11: "SettleWindow",
  12: "AlreadySettled", 13: "NotSettled", 14: "NothingToClaim", 15: "BadQuantity", 16: "Slippage",
  17: "Balance", 18: "Allowance", 19: "NotCreator", 20: "Reserve", 21: "BadConfig", 22: "NotVerified",
};
export const FACTORY_ERRORS: Record<number, string> = { 1: "SlugTaken", 2: "BadSlug", 3: "BadWindow" };
export const GIFT_ERRORS: Record<number, string> = {
  1: "BadAmount", 2: "BadExpiry", 3: "NoGift", 4: "NotOpen", 5: "Expired", 6: "NotExpired", 7: "SelfTip", 8: "KeyReused",
};
export const KOL_ERRORS: Record<number, string> = {
  1: "BadCbor", 2: "BadKey", 3: "BadSignature", 4: "BadDid", 5: "BadPlc", 6: "BadCommit", 7: "BadPath", 8: "BadRecord",
  9: "NotInRepo", 10: "NoClaimText", 11: "StaleProof", 12: "NotBound", 13: "BadAmount", 14: "NoTip", 15: "NotPending",
  16: "TooEarly", 17: "TooManyIds", 18: "NotAPost", 19: "BadTime", 20: "BadUri", 21: "EarlyAccount",
};
export const RAISE_ERRORS: Record<number, string> = {
  1: "BadParams", 2: "NotSaftAdmin", 3: "NoRaise", 4: "NotAllowlisted", 5: "Window", 6: "Duplicate", 7: "BadEscrow",
  8: "HashMismatch", 9: "TooManyInvestors", 10: "TicketLimit", 11: "RoundNotPublished", 12: "AlreadyDrawn",
  13: "NotDrawn", 14: "AlreadyClaimed", 15: "NothingToClaim", 16: "BadMilestone", 17: "MilestoneState", 18: "Vetoed",
  19: "AlreadyVoted", 20: "NoWeight", 21: "NotLaunchable", 22: "Failed", 23: "NotVetoed", 24: "SaftTaken",
  25: "BadToken", 26: "TokenNotReady",
};
export const ACCOUNT_ERRORS: Record<number, string> = { 1: "BadWebAuthn", 2: "UnknownKey", 3: "LastKey", 4: "TooManyKeys" };
export const BEACON_ERRORS: Record<number, string> = {
  1: "InvalidSignature", 2: "SignatureNotInSubgroup", 3: "InvalidRound", 4: "RoundNotInFuture",
  5: "RoundTooFarAhead", 6: "UnknownCommitment", 7: "AlreadyRevealed", 8: "RoundNotPublished",
};

/** Plain-language hints for the errors a person can actually hit. */
const HINTS: Record<string, string> = {
  CommitClosed: "Bidding has closed for this coin.",
  RevealWindow: "Bids can only be opened during the reveal window.",
  SettleWindow: "The auction settles once every bid is open, or when the reveal window ends.",
  NotSettled: "This coin is still in its opening auction.",
  Slippage: "The price moved. Check the new quote and try again.",
  EscrowTooSmall: "Your escrow doesn't cover amount x max price.",
  HashMismatch: "That doesn't match the sealed bid (wrong amount, price or salt).",
  NotOpen: "This gift was already claimed or returned.",
  Expired: "This gift expired and went back to the sender.",
  NoClaimText: "The post doesn't contain zinuk:<your address>.",
  NotBound: "This Bluesky account hasn't claimed yet.",
  EarlyAccount: "This Bluesky account is from the first months and can't claim yet.",
  StaleProof: "A newer post already links this account. Write a new one and use its link.",
  NotAPost: "That link doesn't lead to a Bluesky post.",
  BadTime: "That post's clock is ahead of now. Write a new one and use its link.",
  NoTip: "Nothing is waiting any more.",
  NotPending: "This tip was claimed or came back already.",
  TooEarly: "This tip can't come back yet.",
  BadSlug: "A coin name has 1 to 12 characters: A to Z, 0 to 9 and dashes.",
  RoundNotPublished: "The drand round for this lottery hasn't been submitted to the beacon yet.",
  Window: "That step isn't open right now.",
  NotAllowlisted: "This wallet isn't on the private round's allowlist.",
  TooManyBids: "All places in this opening are taken.",
  TooManyInvestors: "All places in this raise are taken.",
  SlugTaken: "That coin name is taken.",
  SaftTaken: "This token already belongs to another founder or another raise.",
  BadToken: "A raise needs a real Stellar asset as its token.",
  TokenNotReady: "The token can't arrive yet. Add it to your account, or collect it after the launch.",
};

export class ZinukError extends Error {
  constructor(readonly code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ZinukError";
  }
}

/** What went wrong, in words. An RPC node's error arrives as a plain object, which would read "[object Object]". */
export const wordsOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === "string" ? e : typeof (e as { message?: unknown })?.message === "string" ? (e as { message: string }).message : JSON.stringify(e);

/** Turns "Error(Contract, #8)" (and friends) into a named, readable error. */
export function explain(e: unknown, errors: Record<number, string>): ZinukError {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  // The token's own contract counts its errors from 1 as well, so this one is told by its words, not its number.
  if (/trustline entry is missing/i.test(msg)) return new ZinukError("NoTrustline", "This wallet isn't set up to hold that token yet. Try again.");
  const m = msg.match(/Error\(Contract, #(\d+)\)/) ?? msg.match(/"?code"?\s*:\s*(\d+)/);
  if (m) {
    const code = errors[Number(m[1])] ?? `Contract#${m[1]}`;
    return new ZinukError(code, HINTS[code] ?? code);
  }
  if (/insufficient|underfunded|balance/i.test(msg) && /trustline|balance/i.test(msg)) {
    return new ZinukError("Balance", "Not enough balance for this.");
  }
  if (/status code (5\d\d|429)|\b(502|503|504)\b|fetch failed|failed to fetch|network ?error|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(msg)) {
    return new ZinukError("Unreachable", "Stellar testnet isn't answering right now. Try again in a minute.", { cause: e });
  }
  return new ZinukError("Network", wordsOf(e).slice(0, 400));
}
