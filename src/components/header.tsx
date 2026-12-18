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
        </nav>
      </div>
    </header>
  );
}
