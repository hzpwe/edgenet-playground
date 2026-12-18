import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { base58Encode } from "../src/lib/edgenet/base58";
import { bytesToHex } from "../src/lib/edgenet/bytes";
import { SYSTEM_PROGRAM_B58 } from "../src/lib/edgenet/constants";
import { decodeTransaction } from "../src/lib/edgenet/decode";
import { deriveMlDsa44, findTypedSignerAddress } from "../src/lib/edgenet/keys";
import {
  buildMemoMessage,
  buildTransferMessage,
  decodeBlockhash,
  maxMemoBytes,
  signTransaction,
} from "../src/lib/edgenet/wire";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main(): Promise<void> {
const started = performance.now();
const wallet = deriveMlDsa44(crypto.getRandomValues(new Uint8Array(32)));
console.log("keygen+pda", Math.round(performance.now() - started), "ms", "bump", wallet.bump, base58Encode(wallet.address));

const [web3Address, web3Bump] = await PublicKey.findProgramAddress(
  [utf8ToBytes("typed-signer"), Uint8Array.of(0x01), sha256(wallet.publicKey)],
  new PublicKey(SYSTEM_PROGRAM_B58),
);
assert(web3Address.toBase58() === base58Encode(wallet.address), "PDA mismatch vs web3.js");
assert(web3Bump === wallet.bump, "bump mismatch vs web3.js");
assert(base58Encode(findTypedSignerAddress(wallet.publicKey).address) === web3Address.toBase58(), "finder mismatch");

assert(maxMemoBytes() === 4340, "memo cap");
const blockhash = decodeBlockhash("11111111111111111111111111111111");
const empty = buildMemoMessage(wallet.address, blockhash, new Uint8Array());
assert(empty.breakdown.totalBytes === 3852, `empty memo packet ${empty.breakdown.totalBytes}`);
const fullPayload = utf8ToBytes("x".repeat(4340));
const full = buildMemoMessage(wallet.address, blockhash, fullPayload);
assert(full.breakdown.totalBytes === 8192, `full packet ${full.breakdown.totalBytes}`);
const transfer = buildTransferMessage(wallet.address, blockhash, wallet.address, 1n);
assert(transfer.breakdown.totalBytes === 3898, `transfer packet ${transfer.breakdown.totalBytes}`);

const signStarted = performance.now();
const wire = signTransaction(full.message, wallet.secretKey, wallet.publicKey, wallet.bump, wallet.address);
console.log("sign 8192", Math.round(performance.now() - signStarted), "ms", "len", wire.length);
assert(wire.length === 8192, "signed packet");
const decoded = decodeTransaction(wire);
assert(decoded.version === 0x82, "version");
assert(decoded.configMask === 0x0c, "mask");
assert(decoded.instructions[0]?.kind === "memo", "memo kind");
assert(decoded.instructions[0]?.data.length === 4340, "payload");
assert(decoded.signatures[0]?.schemeName === "ML-DSA-44", "scheme");
assert(decoded.signatures[0]?.addressMatches === true, "pda match");
assert(decoded.signatures[0]?.bump === wallet.bump, "bump");
assert(decoded.instructions[0]?.programName === "Memo v1", decoded.instructions[0]?.programName ?? "missing program");
console.log("offline ok", bytesToHex(decoded.message).slice(0, 16));
}

main();
