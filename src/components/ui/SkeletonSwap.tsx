"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Matches `--dur-2` in globals.css: the skeleton/content crossfade. */
const SWAP_MS = 220;

/**
 * Crossfades a loading skeleton into its content (and later back if a fresh
 * load starts). Both layers share one grid cell while the fade runs, so the
 * container never collapses to zero height and the content never flashes an
 * empty state before the data is ready.
 */
export function SkeletonSwap({
  loading,
  skeleton,
  children,
  className = ""
}: {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const hadSkeleton = useRef(loading);
  const [leaving, setLeaving] = useState(false);

  // Layout effect so the crossfade classes are committed before the first paint
  // after loading flips; a passive effect paints one stale full-opacity frame.
  useLayoutEffect(() => {
    if (loading) {
      hadSkeleton.current = true;
      setLeaving(false);
      return;
    }
    if (!hadSkeleton.current) return;
    hadSkeleton.current = false;
    setLeaving(true);
    const timer = setTimeout(() => setLeaving(false), SWAP_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  const showSkeleton = loading || leaving;

  return (
    <div className={`skeleton-swap ${className}`.trim()} aria-busy={loading || undefined}>
      {showSkeleton ? (
        <div
          className={`skeleton-swap__layer skeleton-swap__skeleton${loading ? "" : " is-leaving"}`}
          aria-hidden={!loading}
        >
          {skeleton}
        </div>
      ) : null}
      {!loading ? (
        <div className={`skeleton-swap__layer skeleton-swap__content${leaving ? " is-entering" : ""}`}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
