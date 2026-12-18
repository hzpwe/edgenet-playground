import { bytesToHex } from "./bytes";
import {
  AIRDROP_LAMPORTS,
  COMPUTE_UNIT_LIMIT,
  CONFIG_MASK_CU_AND_DATA,
  EDGENET_RPC,
  LOADED_ACCOUNTS_DATA_SIZE_LIMIT,
  MEMO_V1_B58,
  SYSTEM_PROGRAM_B58,
} from "./constants";

export interface SnippetInput {
  seed: Uint8Array;
  mode: "memo" | "transfer";
  memo: string;
  recipient: string;
  lamports: bigint;
}

const BASE58 = `const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let encoded = "";
  while (value > 0n) {
    const digit = value % 58n;
    value /= 58n;
    encoded = ALPHABET[Number(digit)] + encoded;
  }
  return "1".repeat(zeros) + encoded;
}
function base58Decode(text: string): Uint8Array {
  let zeros = 0;
  while (zeros < text.length && text[zeros] === "1") zeros += 1;
  let value = 0n;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error("Invalid base58 character");
    value = value * 58n + BigInt(digit);
  }
  if (value === 0n) return new Uint8Array(zeros);
  let hex = value.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = hexToBytes(hex);
  const out = new Uint8Array(zeros + body.length);
  out.set(body, zeros);
  return out;
}`;

/**
 * A standalone TypeScript program. It uses the playground wallet, tops the
 * balance up from the Edgenet faucet when needed, and submits the transaction
 * currently described in the UI.
 */
export function renderSnippet(input: SnippetInput): string {
  const seed = bytesToHex(input.seed);
  const memoLiteral = JSON.stringify(input.memo);
  const recipientLiteral = JSON.stringify(input.recipient.trim());
  const lamports = input.lamports > 0n ? input.lamports.toString() : "0";
  const body =
    input.mode === "memo"
      ? `const payload = utf8ToBytes(${memoLiteral});
const addresses = [address, MEMO_V1];
const programIndex = 1;
const accountIndexes = new Uint8Array();
const data = payload;`
      : `const recipient = base58Decode(${recipientLiteral});
if (recipient.length !== 32) throw new Error("Recipient must be a 32-byte address");
const lamports = ${lamports}n;
if (lamports <= 0n) throw new Error("Amount must be positive");
const data = concatBytes(u32(2), u64(lamports));
const addresses = [address, recipient, SYSTEM];
const programIndex = 2;
const accountIndexes = Uint8Array.of(0, 1);`;

  return `// EDGENET PQ — SIMD-0759 ML-DSA-44 transaction, version byte 0x82.
// Runs as-is against ${EDGENET_RPC}.
//
//   npm i @noble/post-quantum @noble/hashes @noble/curves
//   npx tsx edgenet-pq.ts
//
// The seed below is this playground wallet. It is a test-cluster key.
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ed25519 } from "@noble/curves/ed25519.js";

const RPC = ${JSON.stringify(EDGENET_RPC)};

${BASE58}

const seed = hexToBytes("${seed}");
const MEMO_V1 = base58Decode(${JSON.stringify(MEMO_V1_B58)});
const SYSTEM = base58Decode(${JSON.stringify(SYSTEM_PROGRAM_B58)});

function u32(n: number): Uint8Array {
  return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
}
function u16(n: number): Uint8Array {
  return Uint8Array.of(n & 255, (n >>> 8) & 255);
}
${
  input.mode === "transfer"
    ? `function u64(n: bigint): Uint8Array {
  const out = new Uint8Array(8);
  let value = n;
  for (let i = 0; i < 8; i += 1) {
    out[i] = Number(value & 255n);
    value >>= 8n;
  }
  return out;
}`
    : ""
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await response.json();
  if (body.error) throw new Error(body.error.message);
  return body.result as T;
}
function findTypedSigner(publicKey: Uint8Array): { address: Uint8Array; bump: number } {
  const head = [utf8ToBytes("typed-signer"), Uint8Array.of(0x01), sha256(publicKey)];
  const marker = utf8ToBytes("ProgramDerivedAddress");
  for (let bump = 255; bump >= 0; bump -= 1) {
    const hash = sha256(concatBytes(...head, Uint8Array.of(bump), SYSTEM, marker));
    let onCurve = true;
    try { ed25519.Point.fromBytes(hash); } catch { onCurve = false; }
    if (!onCurve) return { address: hash, bump };
  }
  throw new Error("No off-curve typed-signer bump");
}

async function main(): Promise<void> {
const xi = sha256(concatBytes(utf8ToBytes("solana-ml-dsa-44-key-derive-v1"), seed));
const { publicKey, secretKey } = ml_dsa44.keygen(xi);
const { address, bump } = findTypedSigner(publicKey);
console.log("signer", base58Encode(address));

const balance = await rpc<{ value: number }>("getBalance", [base58Encode(address), { commitment: "confirmed" }]);
if (balance.value < 50_000_000) {
  const airdrop = await rpc<string>("requestAirdrop", [base58Encode(address), ${AIRDROP_LAMPORTS}]);
  let funded = false;
  for (let i = 0; i < 40; i += 1) {
    const status = await rpc<{ value: Array<{ err: unknown; confirmationStatus: string | null } | null> }>("getSignatureStatuses", [[airdrop], { searchTransactionHistory: true }]);
    const row = status.value[0];
    if (row?.err) throw new Error(JSON.stringify(row.err));
    if (row?.confirmationStatus === "confirmed" || row?.confirmationStatus === "finalized") { funded = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!funded) throw new Error("Airdrop was not confirmed");
}

const latest = await rpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
const blockhash = base58Decode(latest.value.blockhash);
${body}

const message = concatBytes(
  Uint8Array.of(0x82, 1, 0, 1),
  u32(${CONFIG_MASK_CU_AND_DATA}),
  blockhash,
  Uint8Array.of(1, addresses.length),
  ...addresses,
  u32(${COMPUTE_UNIT_LIMIT}),
  u32(${LOADED_ACCOUNTS_DATA_SIZE_LIMIT}),
  Uint8Array.of(programIndex, accountIndexes.length),
  u16(data.length),
  accountIndexes,
  data,
);
const signature = ml_dsa44.sign(message, secretKey, { context: address });
if (!ml_dsa44.verify(signature, message, publicKey, { context: address })) {
  throw new Error("ML-DSA-44 verify failed");
}
const packet = concatBytes(message, Uint8Array.of(0x01, bump), publicKey, signature);
if (packet.length > 8192) throw new Error("Packet exceeds 8192 bytes: " + packet.length);
const txid = bytesToHex(blake3(concatBytes(utf8ToBytes("solana-tx-message-v1"), message)));
console.log("packet", packet.length, "txid", txid);
const sent = await rpc<string>("sendTransaction", [bytesToBase64(packet), { encoding: "base64", skipPreflight: false }]);
console.log("sent", sent);
let confirmed = false;
for (let i = 0; i < 40; i += 1) {
  const status = await rpc<{ value: Array<{ err: unknown; confirmationStatus: string | null } | null> }>("getSignatureStatuses", [[txid], { searchTransactionHistory: true }]);
  const row = status.value[0];
  if (row?.err) throw new Error(JSON.stringify(row.err));
  if (row?.confirmationStatus === "confirmed" || row?.confirmationStatus === "finalized") {
    const tx = await rpc<{ slot: number; meta: { computeUnitsConsumed: number } }>("getTransaction", [txid, { encoding: "json", maxSupportedTransactionVersion: 2, commitment: "confirmed" }]);
    console.log("confirmed", tx.slot, tx.meta.computeUnitsConsumed);
    confirmed = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!confirmed) throw new Error("Transaction was not confirmed");
}

main();
`;
}
