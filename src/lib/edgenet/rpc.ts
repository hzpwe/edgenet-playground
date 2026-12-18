import { bytesToBase64, bytesToHex } from "./bytes";
import { EDGENET_RPC } from "./constants";
import { transactionId } from "./txid";

export interface SignatureStatus {
  slot: number;
  confirmations: number | null;
  err: unknown;
  confirmationStatus: "processed" | "confirmed" | "finalized" | null;
}

export interface TransactionReceipt {
  txid: string;
  rpcId: string;
  slot: number;
  computeUnits: number;
  fee: number;
  blockTime: number | null;
  confirmationStatus: string;
}

interface RpcSuccess<T> {
  jsonrpc: "2.0";
  id: number | string | null;
  result: T;
  error?: { code: number; message: string; data?: unknown };
}

export class RpcError extends Error {
  code?: number;
  data?: unknown;
  constructor(message: string, code?: number, data?: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

function endpointFor(direct: boolean): string {
  return direct ? EDGENET_RPC : "/api/rpc";
}

export async function rpc<T>(method: string, params: unknown[], direct = false): Promise<T> {
  const response = await fetch(endpointFor(direct), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new RpcError(`RPC ${method} failed (${response.status})`, response.status);
  }
  const body = (await response.json()) as RpcSuccess<T>;
  if (body.error) throw new RpcError(body.error.message, body.error.code, body.error.data);
  return body.result;
}

export async function getSlot(direct = false): Promise<number> {
  return rpc<number>("getSlot", [{ commitment: "confirmed" }], direct);
}

export async function getBalance(address: string, direct = false): Promise<bigint> {
  const result = await rpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }], direct);
  return BigInt(result.value);
}

export async function getLatestBlockhash(direct = false): Promise<string> {
  const result = await rpc<{ value: { blockhash: string } }>(
    "getLatestBlockhash",
    [{ commitment: "confirmed" }],
    direct,
  );
  return result.value.blockhash;
}

export async function requestAirdrop(address: string, lamports: number, direct = false): Promise<string> {
  return rpc<string>("requestAirdrop", [address, lamports], direct);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function confirmSignature(signature: string, direct = false, attempts = 40): Promise<SignatureStatus> {
  for (let i = 0; i < attempts; i += 1) {
    const result = await rpc<{ value: Array<SignatureStatus | null> }>(
      "getSignatureStatuses",
      [[signature], { searchTransactionHistory: true }],
      direct,
    );
    const status = result.value[0];
    if (status?.err) throw new RpcError(`Transaction failed: ${JSON.stringify(status.err)}`);
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
      return status;
    }
    await sleep(500);
  }
  throw new RpcError("Timed out waiting for confirmation");
}

export async function sendWire(wire: Uint8Array, direct = false, skipPreflight = false): Promise<string> {
  return rpc<string>(
    "sendTransaction",
    [bytesToBase64(wire), { encoding: "base64", skipPreflight, preflightCommitment: "confirmed" }],
    direct,
  );
}

export async function fetchTransaction(txid: string, direct = false): Promise<{
  slot: number;
  blockTime: number | null;
  computeUnits: number;
  fee: number;
  err: unknown;
  wire: string;
} | null> {
  const result = await rpc<{
    slot: number;
    blockTime: number | null;
    meta: { err: unknown; fee: number; computeUnitsConsumed: number } | null;
    transaction: [string, string];
  } | null>(
    "getTransaction",
    [txid, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 2 }],
    direct,
  );
  if (!result) return null;
  return {
    slot: result.slot,
    blockTime: result.blockTime,
    computeUnits: result.meta?.computeUnitsConsumed ?? 0,
    fee: result.meta?.fee ?? 0,
    err: result.meta?.err ?? null,
    wire: result.transaction[0],
  };
}

export async function submitAndConfirm(wire: Uint8Array, message: Uint8Array, direct = false): Promise<TransactionReceipt> {
  const txid = bytesToHex(transactionId(message));
  let rpcId = "";
  try {
    rpcId = await sendWire(wire, direct, false);
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    const preflightRejected = /simulation|preflight|sanitize|unsupported/i.test(messageText);
    if (!preflightRejected) throw error;
    rpcId = await sendWire(wire, direct, true);
  }
  const status = await confirmSignature(txid, direct);
  const landed = await fetchTransaction(txid, direct);
  if (!landed) throw new RpcError("Confirmed signature has no transaction yet");
  if (landed.err) throw new RpcError(`Transaction failed: ${JSON.stringify(landed.err)}`);
  return {
    txid,
    rpcId,
    slot: landed.slot,
    computeUnits: landed.computeUnits,
    fee: landed.fee,
    blockTime: landed.blockTime,
    confirmationStatus: status.confirmationStatus ?? "confirmed",
  };
}
