"use client";

import { useState, type ReactNode } from "react";
import { IconCopy } from "./icons";

function highlight(line: string) {
  if (line.trimStart().startsWith("//")) return <span className="text-quiet">{line || " "}</span>;
  const parts = line.split(/(\s+|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:import|from|export|const|let|await|async|return|new|function|if|for|of|throw|true|false|null)\b)/g);
  return parts.map((part, index) => {
    if (!part) return null;
    if (part.startsWith('"') || part.startsWith("'")) return <span key={index} className="text-[#d5d5d8]">{part}</span>;
    if (/^(import|from|export|const|let|await|async|return|new|function|if|for|of|throw|true|false|null)$/.test(part)) {
      return <span key={index} className="text-ink">{part}</span>;
    }
    return <span key={index} className="text-[#c2c2c6]">{part}</span>;
  });
}

export function CodeCard({ code, footer }: { code: string; footer: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");
  const width = String(lines.length).length;

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return (
    <section className="min-w-0 max-w-full overflow-hidden border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="grid h-6 w-6 place-items-center border border-line font-mono text-[10px] text-ink">TS</span>
          <span>TypeScript</span>
        </div>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-2 text-[13px] text-silver hover:text-ink">
          <IconCopy />
          {copied ? "Copied" : "Copy Code"}
        </button>
      </div>
      <div className="max-h-[320px] max-w-full overflow-auto">
        <pre className="px-4 py-3 font-mono text-[12px] leading-[1.65]">
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-[2.4rem_1fr] gap-3">
              <span className="text-right text-quiet">{String(index + 1).padStart(width, "0")}</span>
              <span className="whitespace-pre">{highlight(line)}</span>
            </div>
          ))}
        </pre>
      </div>
      <div className="border-t border-line px-4 py-3">{footer}</div>
    </section>
  );
}
