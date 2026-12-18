import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { base58Decode, base58Encode } from "./base58";
import { concatBytes, u16Le, u32Le, u64Le, utf8ToBytes } from "./bytes";
import {
  COMPUTE_UNIT_LIMIT,
  CONFIG_MASK_CU_AND_DATA,
  LOADED_ACCOUNTS_DATA_SIZE_LIMIT,
  MAX_PACKET_BYTES,
  MEMO_V1_MAX_PAYLOAD,
  MEMO_V1_PROGRAM,
  ML_DSA44_PUBLIC_KEY_LEN,
  ML_DSA44_SIGNATURE_LEN,
  ML_DSA44_TYPED_SIGNATURE_LEN,
  SCHEME_ML_DSA_44,
  SYSTEM_PROGRAM,
  TX_VERSION_V2,
} from "./constants";

export type PacketMode = "memo" | "transfer";

export interface PacketBreakdown {
  headerBytes: number;
  payloadBytes: number;
  signatureBytes: number;
  totalBytes: number;
  maxBytes: number;
  maxPayload: number;
}

export interface BuiltMessage {
  message: Uint8Array;
  payload: Uint8Array;
  breakdown: PacketBreakdown;
  mode: PacketMode;
}

function measure(addressCount: number, accountIndexCount: number, payloadLength: number): PacketBreakdown {
  const messageWithoutPayload =
    1 + // version
    3 + // header
    4 + // config mask
    32 + // blockhash
    1 + // instruction count
    1 + // address count
    addressCount * 32 +
    8 + // two config u32s
    4 + // instruction header
    accountIndexCount;
  const headerBytes = messageWithoutPayload;
  const signatureBytes = ML_DSA44_TYPED_SIGNATURE_LEN;
  const totalBytes = headerBytes + payloadLength + signatureBytes;
  const maxPayload = MAX_PACKET_BYTES - headerBytes - signatureBytes;
  return {
    headerBytes,
    payloadBytes: payloadLength,
    signatureBytes,
    totalBytes,
    maxBytes: MAX_PACKET_BYTES,
    maxPayload,
  };
}

export function measureMemo(payloadLength: number): PacketBreakdown {
  return measure(2, 0, payloadLength);
}

export function measureTransfer(): PacketBreakdown {
  return measure(3, 2, 12);
}

export function maxMemoBytes(): number {
  const max = measureMemo(0).maxPayload;
  if (max !== MEMO_V1_MAX_PAYLOAD) {
    throw new Error(`Memo capacity drifted: expected ${MEMO_V1_MAX_PAYLOAD}, got ${max}`);
  }
  return max;
}

function push(parts: Uint8Array[], chunk: Uint8Array) {
  parts.push(chunk);
}

function buildShell(
  feePayer: Uint8Array,
  blockhash: Uint8Array,
  addresses: Uint8Array[],
  readonlyUnsigned: number,
  programIndex: number,
  accountIndexes: number[],
  data: Uint8Array,
): Uint8Array {
  if (feePayer.length !== 32) throw new Error("Fee payer must be 32 bytes");
  if (blockhash.length !== 32) throw new Error("Blockhash must be 32 bytes");
  if (data.length > 0xffff) throw new Error("Instruction data exceeds u16");
  const parts: Uint8Array[] = [];
  push(parts, Uint8Array.of(TX_VERSION_V2, 1, 0, readonlyUnsigned));
  push(parts, u32Le(CONFIG_MASK_CU_AND_DATA));
  push(parts, blockhash);
  push(parts, Uint8Array.of(1, addresses.length));
  for (const address of addresses) {
    if (address.length !== 32) throw new Error("Address must be 32 bytes");
    push(parts, address);
  }
  push(parts, u32Le(COMPUTE_UNIT_LIMIT));
  push(parts, u32Le(LOADED_ACCOUNTS_DATA_SIZE_LIMIT));
  push(parts, Uint8Array.of(programIndex, accountIndexes.length));
  push(parts, u16Le(data.length));
  if (accountIndexes.length) push(parts, Uint8Array.from(accountIndexes));
  push(parts, data);
  return concatBytes(...parts);
}

export function buildMemoMessage(feePayer: Uint8Array, blockhash: Uint8Array, memo: Uint8Array): BuiltMessage {
  const breakdown = measureMemo(memo.length);
  if (memo.length > breakdown.maxPayload) {
    throw new Error(`Memo is ${memo.length} bytes; Memo v1 holds ${breakdown.maxPayload}`);
  }
  const message = buildShell(feePayer, blockhash, [feePayer, MEMO_V1_PROGRAM], 1, 1, [], memo);
  if (message.length !== breakdown.headerBytes + memo.length) {
    throw new Error("Memo message length does not match the packet model");
  }
  return { message, payload: memo, breakdown: measureMemo(memo.length), mode: "memo" };
}

export function buildTransferMessage(
  feePayer: Uint8Array,
  blockhash: Uint8Array,
  recipient: Uint8Array,
  lamports: bigint,
): BuiltMessage {
  if (lamports <= 0n) throw new Error("Transfer amount must be positive");
  const data = concatBytes(u32Le(2), u64Le(lamports));
  const message = buildShell(feePayer, blockhash, [feePayer, recipient, SYSTEM_PROGRAM], 1, 2, [0, 1], data);
  const breakdown = measureTransfer();
  if (message.length !== breakdown.headerBytes + data.length) {
    throw new Error("Transfer message length does not match the packet model");
  }
  return { message, payload: data, breakdown, mode: "transfer" };
}

export function typedSignature(bump: number, publicKey: Uint8Array, signature: Uint8Array): Uint8Array {
  if (publicKey.length !== ML_DSA44_PUBLIC_KEY_LEN) throw new Error("Public key length");
  if (signature.length !== ML_DSA44_SIGNATURE_LEN) throw new Error("Signature length");
  return concatBytes(Uint8Array.of(SCHEME_ML_DSA_44, bump & 0xff), publicKey, signature);
}

/** Sign the message with the PDA address as the ML-DSA context string and append the typed signature. */
export function signTransaction(
  message: Uint8Array,
  secretKey: Uint8Array,
  publicKey: Uint8Array,
  bump: number,
  address: Uint8Array,
): Uint8Array {
  const signature = ml_dsa44.sign(message, secretKey, { context: address });
  if (!ml_dsa44.verify(signature, message, publicKey, { context: address })) {
    throw new Error("ML-DSA-44 self-check failed");
  }
  const wire = concatBytes(message, typedSignature(bump, publicKey, signature));
  if (wire.length > MAX_PACKET_BYTES) {
    throw new Error(`Packet is ${wire.length} bytes; the Edgenet limit is ${MAX_PACKET_BYTES}`);
  }
  return wire;
}

export function decodeBlockhash(blockhash: string): Uint8Array {
  const bytes = base58Decode(blockhash);
  if (bytes.length !== 32) throw new Error("Blockhash must decode to 32 bytes");
  return bytes;
}

export function encodeAddress(bytes: Uint8Array): string {
  return base58Encode(bytes);
}

export function memoBytes(text: string): Uint8Array {
  return utf8ToBytes(text);
}
