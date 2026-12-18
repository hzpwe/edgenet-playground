import { blake3 } from "@noble/hashes/blake3.js";
import { concatBytes, utf8ToBytes } from "./bytes";
import { TXID_PREFIX } from "./constants";

/** txid = BLAKE3("solana-tx-message-v1" || message), the 64-char hex id Edgenet indexes. */
export function transactionId(message: Uint8Array): Uint8Array {
  return blake3(concatBytes(utf8ToBytes(TXID_PREFIX), message));
}
