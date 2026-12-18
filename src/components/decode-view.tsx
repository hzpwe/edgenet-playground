"use client";

import { useEffect, useState } from "react";
import { base64ToBytes, bytesToHex } from "@/lib/edgenet/bytes";
import { LAST_TX_STORAGE_KEY, MAX_PACKET_BYTES, SAMPLE_TX_ID } from "@/lib/edgenet/constants";
import { decodeTransaction, type DecodedTransaction } from "@/lib/edgenet/decode";
import { fetchTransaction } from "@/lib/edgenet/rpc";
import { formatBytes, formatLamports } from "@/lib/edgenet";

interface ChainMeta {
  slot: number;
  computeUnits: number;
  fee: number;
}

function isHexId(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

function hexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const slice = bytes.subarray(offset, offset + 16);
    const hex = Array.from(slice, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
    lines.push(`${offset.toString(16).padStart(4, "0")}  ${hex}`);
  }
  return lines.join("\n");
}

export function DecodeView({ initialQuery }: { initialQuery: string }) {
  const [input, setInput] = useState(initialQuery);
  const [decoded, setDecoded] = useState<DecodedTransaction | null>(null);
  const [raw, setRaw] = useState<Uint8Array | null>(null);
  const [meta, setMeta] = useState<ChainMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(value: string) {
    const text = value.trim();
    if (!text) {
      setError("Paste a 64-character transaction id or a base64 packet.");
      setDecoded(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isHexId(text)) {
        const fetched = await fetchTransaction(text.toLowerCase());
        if (!fetched) throw new Error("Transaction was not found on Edgenet.");
        if (fetched.err) throw new Error(`Transaction failed: ${JSON.stringify(fetched.err)}`);
        const bytes = base64ToBytes(fetched.wire);
        setRaw(bytes);
        setDecoded(decodeTransaction(bytes));
        setMeta({ slot: fetched.slot, computeUnits: fetched.computeUnits, fee: fetched.fee });
      } else {
        const bytes = base64ToBytes(text.replace(/\s+/g, ""));
        setRaw(bytes);
        setDecoded(decodeTransaction(bytes));
        setMeta(null);
      }
    } catch (cause) {
      setDecoded(null);
      setRaw(null);
      setMeta(null);
      setError(cause instanceof Error ? cause.message : "Could not decode that packet.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!initialQuery) return;
    const timer = window.setTimeout(() => {
      void run(initialQuery);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialQuery]);

  function loadSample() {
    const latest = window.localStorage.getItem(LAST_TX_STORAGE_KEY);
    const value = latest && isHexId(latest) ? latest : SAMPLE_TX_ID;
    setInput(value);
    void run(value);
  }

  const signer = decoded?.signatures[0];

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[760px] flex-col gap-6 px-5 py-8 sm:px-8 lg:py-10">
      <div>
        <h1 className="text-[15px] font-medium">Decode</h1>
        <p className="mt-2 max-w-[46ch] text-sm leading-6 text-silver">
          A 64-character Edgenet transaction id, or the raw base64 bytes of a Transaction V2 packet.
        </p>
      </div>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(input);
        }}
      >
        <label className="sr-only" htmlFor="packet">Transaction id or base64 packet</label>
        <textarea
          id="packet"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          spellCheck={false}
          placeholder={SAMPLE_TX_ID}
          className="h-24 w-full resize-y border border-line bg-surface px-3 py-3 font-mono text-[12px] leading-5 outline-none placeholder:text-quiet"
        />
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className="h-11 flex-1 border border-line bg-surface text-sm hover:border-[#34343a] disabled:opacity-40">
            {busy ? "Decoding" : "Decode"}
          </button>
          <button type="button" onClick={loadSample} disabled={busy} className="h-11 px-4 text-sm text-silver hover:text-ink disabled:opacity-40">
            Sample
          </button>
        </div>
      </form>
      {error ? <p className="text-sm text-ink">{error}</p> : null}
      {decoded && signer ? (
        <div className="border border-line bg-surface">
          <Row label="Version" value={`0x${decoded.version.toString(16).padStart(2, "0")}`} />
          <Row
            label="Header"
            value={`${decoded.numRequiredSignatures} required · ${decoded.numReadonlySigned} readonly signed · ${decoded.numReadonlyUnsigned} readonly unsigned`}
          />
          <Row label="Config mask" value={`0x${decoded.configMask.toString(16).padStart(2, "0")}`} />
          {decoded.configFields.map((field) => (
            <Row key={field.name} label={field.name} value={field.value.toLocaleString("en-US")} />
          ))}
          <Row label="Blockhash" value={decoded.blockhash} mono />
          <Row label="Signer" value={signer.signerAddress} mono />
          <Row label="Scheme" value={signer.schemeName} />
          {signer.bump !== undefined ? <Row label="Bump" value={String(signer.bump)} /> : null}
          {signer.publicKey ? (
            <Row label="Public key" value={`${bytesToHex(signer.publicKey.subarray(0, 8))}… · ${signer.publicKey.length.toLocaleString("en-US")} B`} mono />
          ) : null}
          <Row label="Signature" value={`${signer.signature.length.toLocaleString("en-US")} B`} />
          <Row label="Address check" value={signer.addressMatches ? "Derived PDA matches the signer" : "Derived PDA does not match the signer"} />
          {decoded.instructions.map((instruction, index) => (
            <div key={index} className="border-b border-line px-4 py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="text-silver">Instruction {index}</span>
                <span>{instruction.programName}</span>
              </div>
              <p className="mt-1 text-right font-mono text-[12px] text-quiet">{instruction.programAddress}</p>
              {instruction.kind === "memo" ? (
                <pre className="mt-3 max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-5 text-ink">{instruction.memoText}</pre>
              ) : null}
              {instruction.kind === "transfer" ? (
                <p className="mt-3 text-right text-sm tabular-nums">
                  {formatLamports(instruction.lamports ?? 0n)} SOL
                  {instruction.recipient ? <span className="mt-1 block font-mono text-[12px] text-quiet">{instruction.recipient}</span> : null}
                </p>
              ) : null}
              {instruction.kind === "raw" ? (
                <p className="mt-3 text-right font-mono text-[12px] text-quiet">{instruction.data.length.toLocaleString("en-US")} B</p>
              ) : null}
            </div>
          ))}
          <Row label="Packet" value={`${formatBytes(decoded.packetBytes)} / ${formatBytes(MAX_PACKET_BYTES)}`} />
          {meta ? (
            <Row
              label="Execution"
              value={`slot ${meta.slot.toLocaleString("en-US")} · ${meta.computeUnits.toLocaleString("en-US")} CU · fee ${formatLamports(BigInt(meta.fee))} SOL`}
            />
          ) : null}
        </div>
      ) : null}
      {raw ? (
        <details className="border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm">Wire</summary>
          <pre className="max-h-80 overflow-auto px-4 pb-4 font-mono text-[11px] leading-5 text-quiet">{hexDump(raw)}</pre>
        </details>
      ) : null}
    </div>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line px-4 py-3 text-sm last:border-b-0">
      <span className="shrink-0 text-silver">{label}</span>
      <span className={`min-w-0 break-all text-right ${mono ? "font-mono text-[12px]" : ""}`}>{value}</span>
    </div>
  );
}
