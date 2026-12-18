import { spawn } from "node:child_process";
import { unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { base58Encode } from "../src/lib/edgenet/base58";
import { base64ToBytes, bytesToHex } from "../src/lib/edgenet/bytes";
import {
  AIRDROP_LAMPORTS,
  MEMO_V1_MAX_PAYLOAD,
  SAMPLE_MAX_TX_ID,
  SAMPLE_TX_ID,
  SYSTEM_PROGRAM_B58,
} from "../src/lib/edgenet/constants";
import { decodeTransaction } from "../src/lib/edgenet/decode";
import { deriveMlDsa44, findTypedSignerAddress, randomSeed } from "../src/lib/edgenet/keys";
import {
  confirmSignature,
  fetchTransaction,
  getBalance,
  getLatestBlockhash,
  requestAirdrop,
  submitAndConfirm,
} from "../src/lib/edgenet/rpc";
import { renderSnippet } from "../src/lib/edgenet/snippet";
import { transactionId } from "../src/lib/edgenet/txid";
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

async function offline(): Promise<void> {
  const wallet = deriveMlDsa44(randomSeed());
  const [web3Address, web3Bump] = await PublicKey.findProgramAddress(
    [utf8ToBytes("typed-signer"), Uint8Array.of(0x01), sha256(wallet.publicKey)],
    new PublicKey(SYSTEM_PROGRAM_B58),
  );
  assert(web3Address.toBase58() === base58Encode(wallet.address), "PDA does not match @solana/web3.js");
  assert(web3Bump === wallet.bump, "Bump does not match @solana/web3.js");
  assert(findTypedSignerAddress(wallet.publicKey).bump === wallet.bump, "Finder is not stable");
  assert(maxMemoBytes() === MEMO_V1_MAX_PAYLOAD, "Memo v1 capacity is not 4,340 bytes");
  const blockhash = decodeBlockhash(SYSTEM_PROGRAM_B58);
  const full = buildMemoMessage(wallet.address, blockhash, utf8ToBytes("m".repeat(MEMO_V1_MAX_PAYLOAD)));
  assert(full.breakdown.totalBytes === 8192, `Full memo packet is ${full.breakdown.totalBytes}`);
  const wire = signTransaction(full.message, wallet.secretKey, wallet.publicKey, wallet.bump, wallet.address);
  const decoded = decodeTransaction(wire);
  assert(decoded.packetBytes === 8192, "Signed packet");
  assert(decoded.signatures[0]?.addressMatches === true, "Typed signer address");
  assert(decoded.instructions[0]?.programName === "Memo v1", "Memo program");
  console.log("offline  keygen, PDA, 8,192-byte sign/decode");
}

async function expectKnown(txid: string, check: (decoded: ReturnType<typeof decodeTransaction>, cu: number) => void) {
  const fetched = await fetchTransaction(txid, true);
  assert(fetched, `Missing transaction ${txid}`);
  const wire = base64ToBytes(fetched.wire);
  const decoded = decodeTransaction(wire);
  assert(bytesToHex(transactionId(decoded.message)) === txid, `txid mismatch for ${txid}`);
  assert(decoded.signatures[0]?.addressMatches === true, `signer PDA mismatch for ${txid}`);
  check(decoded, fetched.computeUnits);
  console.log(`decode   ${txid.slice(0, 8)}…  ${decoded.packetBytes} B  ${fetched.computeUnits} CU`);
}

async function runSnippet(source: string): Promise<string> {
  const file = join(process.cwd(), "scripts", ".edgenet-snippet.ts");
  await writeFile(file, source);
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["tsx", file], { cwd: process.cwd() });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
      process.stderr.write(chunk);
    });
    child.on("close", (code) => {
      void unlink(file).catch(() => undefined);
      if (code === 0) resolve(out);
      else reject(new Error(err || out || `snippet exited ${code}`));
    });
  });
}

async function main(): Promise<void> {
  await offline();
  await expectKnown(SAMPLE_TX_ID, (decoded) => {
    assert(decoded.version === 0x82, "sample version");
    assert(decoded.configMask === 0x0c, "sample mask");
    assert(decoded.instructions[0]?.kind === "memo", "sample memo");
    assert(decoded.instructions[0]?.memoText?.includes("ML-DSA-44"), "sample memo text");
    assert(decoded.signatures[0]?.schemeName === "ML-DSA-44", "sample scheme");
    assert(decoded.signatures[0]?.signature.length === 2420, "sample signature length");
  });
  await expectKnown(SAMPLE_MAX_TX_ID, (decoded, cu) => {
    assert(decoded.packetBytes === 8192, "max packet");
    assert(decoded.payloadBytes === 4340, "max payload");
    assert(decoded.instructions[0]?.programName === "Memo v1", "max program");
    assert(decoded.instructions[0]?.accountIndexes.length === 0, "max memo accounts");
    assert(cu === 2723, `max memo CU ${cu}`);
  });

  const wallet = deriveMlDsa44(randomSeed());
  const address = base58Encode(wallet.address);
  console.log("wallet  ", address);
  const airdrop = await requestAirdrop(address, AIRDROP_LAMPORTS, true);
  await confirmSignature(airdrop, true);
  let balance = 0n;
  for (let i = 0; i < 20; i += 1) {
    balance = await getBalance(address, true);
    if (balance >= 1_000_000_000_000n) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert(balance >= 1_000_000_000_000n, `Airdrop balance is ${balance}`);
  console.log("airdrop ", balance.toString(), "lamports");

  const snippet = renderSnippet({
    seed: wallet.seed,
    mode: "memo",
    memo: "edgenet pq snippet",
    recipient: "",
    lamports: 0n,
  });
  const snippetOut = await runSnippet(snippet);
  assert(snippetOut.includes("confirmed"), "Snippet did not confirm");
  const snippetTx = snippetOut.match(/txid ([0-9a-f]{64})/)?.[1];
  assert(snippetTx, "Snippet did not print a txid");
  const snippetFetched = await fetchTransaction(snippetTx, true);
  assert(snippetFetched, "Snippet transaction is not on the cluster");
  const snippetDecoded = decodeTransaction(base64ToBytes(snippetFetched.wire));
  assert(snippetDecoded.instructions[0]?.memoText === "edgenet pq snippet", "Snippet memo text");
  console.log("snippet ", snippetTx);

  const blockhash = decodeBlockhash(await getLatestBlockhash(true));
  const payload = new Uint8Array(MEMO_V1_MAX_PAYLOAD);
  const prefix = utf8ToBytes("edgenet-pq memo-v1 ");
  payload.set(prefix);
  payload.fill(0x61, prefix.length);
  const maxBuilt = buildMemoMessage(wallet.address, blockhash, payload);
  const maxWire = signTransaction(maxBuilt.message, wallet.secretKey, wallet.publicKey, wallet.bump, wallet.address);
  assert(maxWire.length === 8192, "Built max packet");
  const maxReceipt = await submitAndConfirm(maxWire, maxBuilt.message, true);
  const maxFetched = await fetchTransaction(maxReceipt.txid, true);
  assert(maxFetched, "Max transaction missing");
  const maxDecoded = decodeTransaction(base64ToBytes(maxFetched.wire));
  assert(maxDecoded.packetBytes === 8192 && maxDecoded.payloadBytes === 4340, "Landed max packet");
  assert(maxDecoded.instructions[0]?.programName === "Memo v1", "Landed memo program");
  assert(bytesToHex(transactionId(maxDecoded.message)) === maxReceipt.txid, "Landed txid");
  console.log("max     ", maxReceipt.txid, "slot", maxReceipt.slot, "cu", maxReceipt.computeUnits);

  const recipient = deriveMlDsa44(randomSeed());
  const transferHash = decodeBlockhash(await getLatestBlockhash(true));
  const transfer = buildTransferMessage(wallet.address, transferHash, recipient.address, 1_000_000_000n);
  const transferWire = signTransaction(
    transfer.message,
    wallet.secretKey,
    wallet.publicKey,
    wallet.bump,
    wallet.address,
  );
  const transferReceipt = await submitAndConfirm(transferWire, transfer.message, true);
  const received = await getBalance(base58Encode(recipient.address), true);
  assert(received === 1_000_000_000n, `Recipient balance ${received}`);
  const transferDecoded = decodeTransaction(base64ToBytes((await fetchTransaction(transferReceipt.txid, true))!.wire));
  assert(transferDecoded.instructions[0]?.kind === "transfer", "Transfer kind");
  assert(transferDecoded.instructions[0]?.lamports === 1_000_000_000n, "Transfer amount");
  console.log("transfer", transferReceipt.txid, "slot", transferReceipt.slot);
  console.log("PASS");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
