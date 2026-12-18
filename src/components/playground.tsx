"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { base58Decode, base58Encode } from "@/lib/edgenet/base58";
import { bytesToHex, hexToBytes } from "@/lib/edgenet/bytes";
import {
  AIRDROP_LAMPORTS,
  LAST_TX_STORAGE_KEY,
  MAX_PACKET_BYTES,
  SEED_STORAGE_KEY,
} from "@/lib/edgenet/constants";
import { deriveMlDsa44, randomSeed, type MlDsaWallet } from "@/lib/edgenet/keys";
import {
  confirmSignature,
  getBalance,
  getLatestBlockhash,
  requestAirdrop,
  submitAndConfirm,
} from "@/lib/edgenet/rpc";
import { renderSnippet } from "@/lib/edgenet/snippet";
import {
  buildMemoMessage,
  buildTransferMessage,
  decodeBlockhash,
  formatBytes,
  formatLamports,
  measureMemo,
  measureTransfer,
  memoBytes,
  shortenTx,
  signTransaction,
  solToLamports,
  type PacketMode,
} from "@/lib/edgenet";
import { CodeCard } from "./code-card";
import { IconCheck, IconCopy, IconFaucet, IconGenerate, IconSend } from "./icons";

interface Receipt {
  txid: string;
  slot: number;
  computeUnits: number;
  time: string;
}

function clock(date = new Date()): string {
  return date.toLocaleTimeString("en-GB", { hour12: false });
}

function shorten(address: string): string {
  if (address.length <= 13) return address;
  return `${address.slice(0, 5)}…${address.slice(-6)}`;
}

export function Playground() {
  const [wallet, setWallet] = useState<MlDsaWallet | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [mode, setMode] = useState<PacketMode>("memo");
  const [memo, setMemo] = useState("");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Awaiting signature");
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let stopped = false;
    const timer = window.setTimeout(() => {
      const stored = window.localStorage.getItem(SEED_STORAGE_KEY);
      const seed = stored && /^[0-9a-fA-F]{64}$/.test(stored) ? hexToBytes(stored) : randomSeed();
      if (!stored) window.localStorage.setItem(SEED_STORAGE_KEY, bytesToHex(seed));
      const next = deriveMlDsa44(seed);
      if (stopped) return;
      setWallet(next);
      void getBalance(base58Encode(next.address))
        .then((value) => {
          if (!stopped) setBalance(value);
        })
        .catch(() => {
          if (!stopped) setBalance(0n);
        });
    }, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!wallet) return;
    const address = base58Encode(wallet.address);
    const timer = window.setInterval(() => {
      void getBalance(address).then(setBalance).catch(() => undefined);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [wallet]);

  const memoPayload = useMemo(() => memoBytes(memo), [memo]);
  const lamports = solToLamports(amount);
  let recipientBytes: Uint8Array | null = null;
  if (recipient.trim()) {
    try {
      const decoded = base58Decode(recipient.trim());
      recipientBytes = decoded.length === 32 ? decoded : null;
    } catch {
      recipientBytes = null;
    }
  }
  const breakdown = mode === "memo" ? measureMemo(memoPayload.length) : measureTransfer();
  const oversize = breakdown.totalBytes > MAX_PACKET_BYTES;
  const fee = 5000n;
  const transferReady = recipientBytes !== null && lamports !== null && lamports > 0n && (balance === null || balance >= lamports + fee);
  const canSend = Boolean(wallet) && !busy && !oversize && (mode === "memo" || transferReady);
  const address = wallet ? base58Encode(wallet.address) : "";
  const snippet = wallet
    ? renderSnippet({
        seed: wallet.seed,
        mode,
        memo,
        recipient: recipient.trim(),
        lamports: lamports ?? 0n,
      })
    : "// Deriving the ML-DSA-44 playground key…";

  function remember(next: MlDsaWallet) {
    window.localStorage.setItem(SEED_STORAGE_KEY, bytesToHex(next.seed));
    setWallet(next);
    setBalance(null);
    setReceipt(null);
    setError(null);
    setStatus("Awaiting signature");
    void getBalance(base58Encode(next.address)).then(setBalance).catch(() => setBalance(0n));
  }

  function generate() {
    remember(deriveMlDsa44(randomSeed()));
  }

  async function copyAddress() {
    if (!address) return;
    await navigator.clipboard.writeText(address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  async function faucet() {
    if (!wallet || busy) return;
    setBusy(true);
    setError(null);
    setReceipt(null);
    setStatus("Requesting 1,000 SOL");
    try {
      const signature = await requestAirdrop(base58Encode(wallet.address), AIRDROP_LAMPORTS);
      setStatus("Confirming airdrop");
      await confirmSignature(signature);
      const next = await getBalance(base58Encode(wallet.address));
      setBalance(next);
      setStatus("Airdrop confirmed");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Airdrop failed";
      setError(message);
      setStatus(message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!wallet || !canSend) return;
    setBusy(true);
    setError(null);
    setReceipt(null);
    setStatus("Signing");
    try {
      await new Promise((resolve) => setTimeout(resolve, 16));
      const blockhash = decodeBlockhash(await getLatestBlockhash());
      const built =
        mode === "memo"
          ? buildMemoMessage(wallet.address, blockhash, memoPayload)
          : buildTransferMessage(wallet.address, blockhash, recipientBytes as Uint8Array, lamports as bigint);
      const wire = signTransaction(built.message, wallet.secretKey, wallet.publicKey, wallet.bump, wallet.address);
      setStatus("Confirming");
      const landed = await submitAndConfirm(wire, built.message);
      const nextReceipt = {
        txid: landed.txid,
        slot: landed.slot,
        computeUnits: landed.computeUnits,
        time: clock(landed.blockTime ? new Date(landed.blockTime * 1000) : new Date()),
      };
      setReceipt(nextReceipt);
      setStatus("Confirmed");
      window.localStorage.setItem(LAST_TX_STORAGE_KEY, landed.txid);
      setBalance(await getBalance(base58Encode(wallet.address)));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Send failed";
      setError(message);
      setStatus(message);
    } finally {
      setBusy(false);
    }
  }

  const used = Math.min(breakdown.totalBytes, MAX_PACKET_BYTES);
  const scale = used / MAX_PACKET_BYTES;
  const headerShare = breakdown.headerBytes / Math.max(breakdown.totalBytes, 1);
  const payloadShare = breakdown.payloadBytes / Math.max(breakdown.totalBytes, 1);
  const signatureShare = breakdown.signatureBytes / Math.max(breakdown.totalBytes, 1);

  return (
    <div className="mx-auto grid w-full max-w-[1120px] gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:gap-12 lg:py-10">
      <div className="flex min-w-0 flex-col gap-9">
        <section>
          <h1 className="text-[15px] font-medium tracking-[0.01em]">01 Wallet</h1>
          <div className="mt-5 flex items-start justify-between gap-4">
            <div>
              <p className="text-[12px] text-silver">Address</p>
              <p className="mt-1 font-mono text-[15px] tracking-tight">{address ? shorten(address) : "—"}</p>
            </div>
            <button
              type="button"
              onClick={() => void copyAddress()}
              disabled={!address}
              className="mt-4 inline-flex items-center gap-1.5 text-[12px] text-silver hover:text-ink disabled:opacity-40"
              aria-label="Copy address"
            >
              <IconCopy />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-5 text-[12px] text-silver">Balance</p>
          <p className="mt-1 text-[28px] font-medium tracking-[-0.03em] tabular-nums">
            {balance === null ? "—" : `${formatLamports(balance)} SOL`}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={generate} disabled={busy} className="flex h-11 items-center justify-center gap-2 border border-line bg-surface text-sm hover:border-[#34343a] disabled:opacity-40">
              <IconGenerate />
              Generate
            </button>
            <button type="button" onClick={() => void faucet()} disabled={!wallet || busy} className="flex h-11 items-center justify-center gap-2 border border-line bg-surface text-sm hover:border-[#34343a] disabled:opacity-40">
              <IconFaucet />
              Faucet
            </button>
          </div>
        </section>

        <section>
          <h2 className="text-[15px] font-medium tracking-[0.01em]">02 Message</h2>
          {mode === "memo" ? (
            <div className="relative mt-4">
              <label className="sr-only" htmlFor="memo">Message</label>
              <textarea
                id="memo"
                value={memo}
                onChange={(event) => setMemo(event.target.value)}
                placeholder="Enter your message"
                spellCheck={false}
                className="h-36 w-full resize-y border border-line bg-surface px-3 py-3 pb-8 text-sm outline-none placeholder:text-quiet"
              />
              <p className={`pointer-events-none absolute bottom-3 right-3 font-mono text-[11px] tabular-nums ${oversize ? "text-ink" : "text-quiet"}`}>
                {memoPayload.length.toLocaleString("en-US")} / {breakdown.maxPayload.toLocaleString("en-US")}
              </p>
            </div>
          ) : (
            <div className="mt-4 grid gap-3">
              <label className="grid gap-1.5">
                <span className="text-[12px] text-silver">Recipient</span>
                <input
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  placeholder="Base58 address"
                  spellCheck={false}
                  autoComplete="off"
                  className="h-11 border border-line bg-surface px-3 font-mono text-[13px] outline-none placeholder:text-quiet"
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-[12px] text-silver">Amount</span>
                <span className="relative">
                  <input
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    className="h-11 w-full border border-line bg-surface px-3 pr-14 font-mono text-[13px] outline-none placeholder:text-quiet"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-quiet">SOL</span>
                </span>
              </label>
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              aria-pressed={mode === "memo"}
              onClick={() => setMode("memo")}
              className={`h-9 px-4 text-sm ${mode === "memo" ? "border border-line bg-surface text-ink" : "text-silver hover:text-ink"}`}
            >
              Memo
            </button>
            <button
              type="button"
              aria-pressed={mode === "transfer"}
              onClick={() => setMode("transfer")}
              className={`h-9 px-4 text-sm ${mode === "transfer" ? "border border-line bg-surface text-ink" : "text-silver hover:text-ink"}`}
            >
              Transfer
            </button>
          </div>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!canSend}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 bg-crimson text-sm font-medium text-white hover:brightness-110 disabled:opacity-40"
          >
            <IconSend />
            {status === "Signing" || status === "Confirming" ? status : "Sign & Send"}
          </button>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <section>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[15px] font-medium">Packet (8 KB)</h2>
            <p className="font-mono text-[12px] tabular-nums text-silver">
              <span className="text-ink">{formatBytes(breakdown.totalBytes)}</span>
              {" / "}
              {formatBytes(MAX_PACKET_BYTES)}
            </p>
          </div>
          <div className="relative mt-4 h-11">
            <div className="absolute inset-x-0 top-2 h-7 overflow-hidden border border-line bg-canvas">
              <div className="flex h-full" style={{ width: `${scale * 100}%` }}>
                <div className="h-full bg-[#3a3a40]" style={{ width: `${headerShare * 100}%` }} />
                <div className="h-full bg-ink" style={{ width: `${payloadShare * 100}%` }} />
                <div className="h-full bg-[#8d8d93]" style={{ width: `${signatureShare * 100}%` }} />
              </div>
            </div>
            <div className="absolute top-0" style={{ left: `calc(${scale * 100}% - 3px)` }}>
              <div className="mx-auto h-1.5 w-1.5 rounded-full bg-crimson" />
              <div className="mx-auto h-7 w-px bg-crimson" />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-quiet">
            <span>Header {formatBytes(breakdown.headerBytes)}</span>
            <span>Payload {formatBytes(breakdown.payloadBytes)}</span>
            <span>ML-DSA-44 Sig {formatBytes(breakdown.signatureBytes)}</span>
          </div>
        </section>

        <CodeCard
          code={snippet}
          footer={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" aria-live="polite">
              <span className="inline-flex items-center gap-2">
                {receipt || status === "Airdrop confirmed" ? (
                  <IconCheck />
                ) : (
                  <span className="inline-block h-2 w-2 rounded-full border border-quiet" />
                )}
                <span className={error || receipt || status === "Airdrop confirmed" ? "text-ink" : "text-silver"}>{error ?? status}</span>
              </span>
              {receipt ? (
                <>
                  <Link href={`/decode?tx=${receipt.txid}`} className="font-mono text-[12px] text-ink underline decoration-[#3a3a40] underline-offset-4">
                    {shortenTx(receipt.txid)}
                  </Link>
                  <span className="font-mono text-[12px] text-quiet">
                    slot {receipt.slot.toLocaleString("en-US")} · {receipt.computeUnits.toLocaleString("en-US")} CU
                  </span>
                  <span className="ml-auto font-mono text-[12px] text-silver">{receipt.time}</span>
                </>
              ) : null}
            </div>
          }
        />
      </div>
    </div>
  );
}
