export { base58Decode, base58Encode } from "./base58";
export { base64ToBytes, bytesToBase64, bytesToHex, hexToBytes, utf8ToBytes } from "./bytes";
export {
  AIRDROP_LAMPORTS,
  COMPUTE_UNIT_LIMIT,
  EDGENET_RPC,
  LAMPORTS_PER_SOL,
  LAST_TX_STORAGE_KEY,
  LOADED_ACCOUNTS_DATA_SIZE_LIMIT,
  MAX_PACKET_BYTES,
  MEMO_V1_MAX_PAYLOAD,
  SAMPLE_MAX_TX_ID,
  SAMPLE_TX_ID,
  SEED_STORAGE_KEY,
} from "./constants";
export { decodeTransaction } from "./decode";
export type { DecodedInstruction, DecodedSignature, DecodedTransaction } from "./decode";
export { deriveMlDsa44, findTypedSignerAddress, randomSeed } from "./keys";
export type { MlDsaWallet } from "./keys";
export {
  confirmSignature,
  fetchTransaction,
  getBalance,
  getLatestBlockhash,
  getSlot,
  requestAirdrop,
  RpcError,
  submitAndConfirm,
} from "./rpc";
export type { TransactionReceipt } from "./rpc";
export { renderSnippet } from "./snippet";
export { transactionId } from "./txid";
export {
  buildMemoMessage,
  buildTransferMessage,
  decodeBlockhash,
  encodeAddress,
  maxMemoBytes,
  measureMemo,
  measureTransfer,
  memoBytes,
  signTransaction,
} from "./wire";
export type { BuiltMessage, PacketBreakdown, PacketMode } from "./wire";

export function formatLamports(lamports: bigint): string {
  const negative = lamports < 0n;
  const value = negative ? -lamports : lamports;
  const whole = value / 1_000_000_000n;
  const fraction = value % 1_000_000_000n;
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (fraction === 0n) return `${negative ? "-" : ""}${wholeText}`;
  const fractionText = fraction.toString().padStart(9, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${wholeText}.${fractionText}`;
}

export function formatBytes(value: number): string {
  return `${value.toLocaleString("en-US")} B`;
}

export function shortenAddress(address: string, head = 5, tail = 6): string {
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function shortenTx(txid: string): string {
  if (txid.length <= 20) return txid;
  return `${txid.slice(0, 8)}…${txid.slice(-8)}`;
}

export function solToLamports(input: string): bigint | null {
  const text = input.trim();
  if (!/^\d+(\.\d{0,9})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  try {
    return BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
  } catch {
    return null;
  }
}
