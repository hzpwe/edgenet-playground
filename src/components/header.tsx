"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getSlot } from "@/lib/edgenet/rpc";

export function Header() {
  const path = usePathname();
  const [slot, setSlot] = useState<number | null>(null);
  const playground = path === "/";
  const decode = path.startsWith("/decode");

  useEffect(() => {
    let stopped = false;
    async function tick() {
      try {
        const next = await getSlot();
        if (!stopped) setSlot(next);
      } catch {
        if (!stopped) setSlot(null);
      }
    }
    void tick();
    const timer = window.setInterval(() => void tick(), 8000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  const live = slot !== null;

  return (
    <header className="border-b border-line">
      <div className="mx-auto flex h-16 w-full max-w-[1120px] items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-[15px] tracking-[0.16em] text-ink sm:text-[17px]">EDGENET PQ</span>
          <span
            className={`inline-block h-[7px] w-[7px] rounded-full ${live ? "bg-crimson" : "bg-line"}`}
            title={slot === null ? "Edgenet unreachable" : `Edgenet live · slot ${slot.toLocaleString("en-US")}`}
          />
        </div>
        <nav className="flex items-center gap-6 text-[13px] tracking-[0.04em]">
          <Link
            href="/"
            className={playground ? "text-ink underline decoration-1 underline-offset-[10px]" : "text-silver hover:text-ink"}
            aria-current={playground ? "page" : undefined}
          >
            Playground
          </Link>
          <Link
            href="/decode"
            className={decode ? "text-ink underline decoration-1 underline-offset-[10px]" : "text-silver hover:text-ink"}
            aria-current={decode ? "page" : undefined}
          >
            Decode
          </Link>
          <a
            href="https://github.com/hzpwe/edgenet-playground"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            className="flex items-center gap-1.5 text-silver hover:text-ink"
          >
            <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span className="hidden sm:inline">GitHub</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
