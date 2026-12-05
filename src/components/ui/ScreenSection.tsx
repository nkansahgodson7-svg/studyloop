"use client";

import type { ReactNode } from "react";
import { useLayoutEffect, useState } from "react";
import { useNavTransition } from "@/components/AppShell";

/**
 * The id of the last navigation whose entry animation has played. A route's
 * loading screen and then its page both mount for the same navigation; only
 * the first should slide in, or the screen would slide in twice.
 */
let lastAnimatedNavId = 0;
/** When that navigation's entry animation started (performance.now()). */
let lastAnimatedAt = 0;

/** Matches the longest entry animation in globals.css (.screen--push-in). */
const ENTRY_MS = 300;

export function ScreenSection({
  className = "",
  children,
  onAnimationEnd: onAnimationEndProp,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & React.HTMLAttributes<HTMLElement>) {
  const { dir, id } = useNavTransition();
  const [entry, setEntry] = useState<{ cls: string; delayMs: number }>(() => {
    const cls = dir === "push" ? "screen--push-in" : dir === "fade" ? "screen--fade-in" : "";
    if (!cls) return { cls: "", delayMs: 0 };
    if (id !== lastAnimatedNavId) return { cls, delayMs: 0 };
    // The page replacing this navigation's loading screen mid-slide picks the
    // slide up where it is (a negative delay) instead of snapping into place.
    const elapsed = performance.now() - lastAnimatedAt;
    return elapsed < ENTRY_MS ? { cls, delayMs: -elapsed } : { cls: "", delayMs: 0 };
  });

  // Marked after commit, so a render React discards does not use it up.
  useLayoutEffect(() => {
    if (id > lastAnimatedNavId) {
      lastAnimatedNavId = id;
      lastAnimatedAt = performance.now();
    }
  }, [id]);

  return (
    <section
      className={`screen ${className} ${entry.cls}`}
      style={{
        zIndex: dir === "push" || dir === "fade" ? 2 : 1,
        ...(entry.delayMs ? { animationDelay: `${Math.round(entry.delayMs)}ms` } : null)
      }}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setEntry({ cls: "", delayMs: 0 });
        onAnimationEndProp?.(event);
      }}
      {...rest}
    >
      {children}
    </section>
  );
}
