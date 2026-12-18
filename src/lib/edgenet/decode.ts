import { base58Encode } from "./base58";
import { equalBytes, readU16Le, readU32Le, readU64Le } from "./bytes";
import {
  MEMO_V1_B58,
  MEMO_V1_PROGRAM,
  MEMO_V2_B58,
  MEMO_V2_PROGRAM,
  ML_DSA44_PUBLIC_KEY_LEN,
  ML_DSA44_SIGNATURE_LEN,
  SCHEME_ED25519,
  SCHEME_ML_DSA_44,
  SYSTEM_PROGRAM,
  SYSTEM_PROGRAM_B58,
  TX_VERSION_V2,
} from "./constants";
import { typedSignerAddressAtBump } from "./keys";

export interface DecodedConfigField {
  name: string;
  value: bigint;
}

export interface DecodedInstruction {
  programIndex: number;
  programAddress: string;
  programName: string;
  accountIndexes: number[];
  data: Uint8Array;
  kind: "memo" | "transfer" | "raw";
  memoText?: string;
  lamports?: bigint;
  recipient?: string;
}

export interface DecodedSignature {
  scheme: number;
  schemeName: string;
  bump?: number;
  publicKey?: Uint8Array;
  signature: Uint8Array;
  derivedAddress?: string;
  addressMatches?: boolean;
  signerAddress: string;
}

export interface DecodedTransaction {
  version: number;
  numRequiredSignatures: number;
  numReadonlySigned: number;
  numReadonlyUnsigned: number;
  configMask: number;
  configFields: DecodedConfigField[];
  blockhash: string;
  addresses: string[];
  instructions: DecodedInstruction[];
  signatures: DecodedSignature[];
  message: Uint8Array;
  payloadBytes: number;
  headerBytes: number;
  packetBytes: number;
}

const BIT_NAMES: Record<number, string> = {
  2: "Compute unit limit",
  3: "Loaded accounts data size limit",
  4: "Heap size",
};

function programName(address: string): string {
  if (address === SYSTEM_PROGRAM_B58) return "System Program";
  if (address === MEMO_V1_B58) return "Memo v1";
  if (address === MEMO_V2_B58) return "Memo v2";
  return "Program";
}

function readConfig(mask: number, bytes: Uint8Array, offset: number): { fields: DecodedConfigField[]; offset: number } {
  const fields: DecodedConfigField[] = [];
  let cursor = offset;
  let bit = 0;
  while (bit < 32) {
    if (((mask >>> bit) & 1) === 0) {
      bit += 1;
      continue;
    }
    if (bit === 0 && (mask & 0b11) === 0b11) {
      const low = readU32Le(bytes, cursor);
      const high = readU32Le(bytes, cursor + 4);
      fields.push({ name: "Priority fee", value: BigInt(low) + (BigInt(high) << 32n) });
      cursor += 8;
      bit += 2;
      continue;
    }
    const value = readU32Le(bytes, cursor);
    fields.push({ name: BIT_NAMES[bit] ?? `Config bit ${bit}`, value: BigInt(value) });
    cursor += 4;
    bit += 1;
  }
  return { fields, offset: cursor };
}

export function decodeTransaction(bytes: Uint8Array): DecodedTransaction {
  if (bytes.length < 4) throw new Error("Transaction is too short");
  let offset = 0;
  const version = bytes[offset];
  offset += 1;
  if (version !== TX_VERSION_V2) {
    throw new Error(`Version byte is 0x${version.toString(16).padStart(2, "0")}; Edgenet TxV2 is 0x82`);
  }
  const numRequiredSignatures = bytes[offset];
  const numReadonlySigned = bytes[offset + 1];
  const numReadonlyUnsigned = bytes[offset + 2];
  offset += 3;
  if (numRequiredSignatures < 1) throw new Error("Transaction requires at least one signer");
  const configMask = readU32Le(bytes, offset);
  offset += 4;
  const blockhashBytes = bytes.subarray(offset, offset + 32);
  offset += 32;
  const instructionCount = bytes[offset];
  const addressCount = bytes[offset + 1];
  offset += 2;
  if (addressCount < numRequiredSignatures + numReadonlyUnsigned) {
    throw new Error("Address count is smaller than the header requires");
  }
  const addressBytes: Uint8Array[] = [];
  const addresses: string[] = [];
  for (let i = 0; i < addressCount; i += 1) {
    const raw = bytes.subarray(offset, offset + 32);
    addressBytes.push(raw);
    addresses.push(base58Encode(raw));
    offset += 32;
  }
  const config = readConfig(configMask, bytes, offset);
  offset = config.offset;

  const instructions: DecodedInstruction[] = [];
  let payloadBytes = 0;
  for (let i = 0; i < instructionCount; i += 1) {
    const programIndex = bytes[offset];
    const accountCount = bytes[offset + 1];
    const dataLength = readU16Le(bytes, offset + 2);
    offset += 4;
    if (programIndex >= addressCount) throw new Error(`Instruction ${i} program index is out of range`);
    const accountIndexes = Array.from(bytes.subarray(offset, offset + accountCount));
    offset += accountCount;
    for (const index of accountIndexes) {
      if (index >= addressCount) throw new Error(`Instruction ${i} account index is out of range`);
    }
    const data = bytes.subarray(offset, offset + dataLength);
    offset += dataLength;
    payloadBytes += dataLength;
    const programAddress = addresses[programIndex];
    const programRaw = addressBytes[programIndex];
    const decoded = decodeInstruction(programRaw, programAddress, programIndex, accountIndexes, data, addresses);
    instructions.push(decoded);
  }

  const messageEnd = offset;
  const signatures: DecodedSignature[] = [];
  for (let i = 0; i < numRequiredSignatures; i += 1) {
    const scheme = bytes[offset];
    offset += 1;
    const signerAddress = addresses[i] ?? "";
    if (scheme === SCHEME_ED25519) {
      const signature = bytes.subarray(offset, offset + 64);
      offset += 64;
      signatures.push({
        scheme,
        schemeName: "Ed25519",
        signature,
        signerAddress,
        addressMatches: true,
      });
      continue;
    }
    if (scheme !== SCHEME_ML_DSA_44) {
      throw new Error(`Unknown signature scheme 0x${scheme.toString(16).padStart(2, "0")}`);
    }
    const bump = bytes[offset];
    offset += 1;
    const publicKey = bytes.subarray(offset, offset + ML_DSA44_PUBLIC_KEY_LEN);
    offset += ML_DSA44_PUBLIC_KEY_LEN;
    const signature = bytes.subarray(offset, offset + ML_DSA44_SIGNATURE_LEN);
    offset += ML_DSA44_SIGNATURE_LEN;
    let derivedAddress: string | undefined;
    let addressMatches = false;
    try {
      const derived = typedSignerAddressAtBump(publicKey, bump);
      derivedAddress = base58Encode(derived);
      addressMatches = equalBytes(derived, addressBytes[i] ?? new Uint8Array());
    } catch {
      addressMatches = false;
    }
    signatures.push({
      scheme,
      schemeName: "ML-DSA-44",
      bump,
      publicKey,
      signature,
      derivedAddress,
      addressMatches,
      signerAddress,
    });
  }

  if (offset !== bytes.length) {
    throw new Error(`Typed signatures ended at byte ${offset}; packet is ${bytes.length} bytes`);
  }

  return {
    version,
    numRequiredSignatures,
    numReadonlySigned,
    numReadonlyUnsigned,
    configMask,
    configFields: config.fields,
    blockhash: base58Encode(blockhashBytes),
    addresses,
    instructions,
    signatures,
    message: bytes.subarray(0, messageEnd),
    payloadBytes,
    headerBytes: messageEnd - payloadBytes,
    packetBytes: bytes.length,
  };
}

function decodeInstruction(
  programRaw: Uint8Array,
  programAddress: string,
  programIndex: number,
  accountIndexes: number[],
  data: Uint8Array,
  addresses: string[],
): DecodedInstruction {
  const base = {
    programIndex,
    programAddress,
    programName: programName(programAddress),
    accountIndexes,
    data,
  };
  if (equalBytes(programRaw, MEMO_V1_PROGRAM) || equalBytes(programRaw, MEMO_V2_PROGRAM)) {
    return { ...base, kind: "memo", memoText: new TextDecoder("utf-8", { fatal: false }).decode(data) };
  }
  if (equalBytes(programRaw, SYSTEM_PROGRAM) && data.length === 12 && readU32Le(data, 0) === 2) {
    const lamports = readU64Le(data, 4);
    const recipientIndex = accountIndexes[1];
    return {
      ...base,
      kind: "transfer",
      lamports,
      recipient: recipientIndex === undefined ? undefined : addresses[recipientIndex],
    };
  }
  return { ...base, kind: "raw" };
}
