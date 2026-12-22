"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { directionFor, rootPath, titleFor, type NavDirection } from "@/lib/navigation";
import { rememberRoute } from "@/lib/client/history";
import { useOptimisticNavigation } from "@/lib/client/optimistic-nav";
import { TabBar } from "@/components/ui/TabBar";
import { NavProgress } from "@/components/ui/NavProgress";
import { RouteSkeleton } from "@/components/ui/RouteSkeleton";
import { ToastProvider } from "@/components/ui/Toast";
import { SheetProvider } from "@/components/ui/Sheet";

interface ExitState {
  key: string;
  dir: NavDirection;
  html: string;
  scrollTop: number;
}

export interface NavTransition {
  dir: NavDirection;
  /** Increments once per committed route change. */
  id: number;
}

const NavDirectionContext = createContext<NavTransition>({ dir: "none", id: 0 });

export function useNavTransition(): NavTransition {
  return useContext(NavDirectionContext);
}

export function useNavDirection(): NavDirection {
  return useContext(NavDirectionContext).dir;
}

// Matches `--dur-2` (220ms) in globals.css, the shared route-transition duration.
const EXIT_DURATION: Record<NavDirection, number> = { push: 220, pop: 220, fade: 220, none: 0 };

/**
 * How long a navigation may take before the shell takes over with a
 * destination skeleton. Fast navigations stay quiet; slow ones never show the
 * old screen as if the click did nothing.
 */
const GHOST_DELAY_MS = 120;

interface NavState extends NavTransition {
  /** The pathname this state was computed for. */
  key: string | null;
  exit: ExitState | null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  // Only ever written after a commit. Route changes render as interruptible
  // transitions, so React can render with the new pathname, throw that render
  // away and render again. Writing "previous path" during render made the
  // retried render see no change (no animation), or made the still-current
  // screen render against the abandoned path and slide out backwards.
  const committedPath = useRef<string | null>(null);
  const ghostWasShown = useRef(false);
  const { pending, pendingTarget } = useOptimisticNavigation();
  const viewRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLElement | null>(null);
  const [nav, setNav] = useState<NavState>({ key: null, dir: "none", id: 0, exit: null });
  const [ghostPath, setGhostPath] = useState<string | null>(null);

  // Derived state, recomputed until it is committed: idempotent if a render is
  // discarded, because nothing outside React state is written here.
  const prev = committedPath.current;
  if (prev !== null && prev !== pathname && nav.key !== pathname) {
    // If the destination skeleton was already on screen, the user has already
    // seen the move; sliding the old screen back in to animate it out again
    // was the "flash back" glitch.
    const dir = ghostWasShown.current ? "none" : directionFor(prev, pathname);
    let exit: ExitState | null = null;
    if (dir !== "none") {
      // The DOM still shows the committed (old) screen during this render.
      const el = viewRef.current?.querySelector(".screen") as HTMLElement | null;
      if (el) exit = { key: pathname, dir, html: el.innerHTML, scrollTop: el.scrollTop };
    }
    setNav({ key: pathname, dir, id: nav.id + 1, exit });
  }

  useLayoutEffect(() => {
    committedPath.current = pathname;
  }, [pathname]);

  const exit = nav.exit;
  useEffect(() => {
    if (!exit) return;
    const timer = setTimeout(() => setNav((current) => (current.exit === exit ? { ...current, exit: null } : current)), EXIT_DURATION[exit.dir]);
    return () => clearTimeout(timer);
  }, [exit]);

  useEffect(() => {
    rememberRoute(pathname);
  }, [pathname]);

  useEffect(() => {
    document.title = `${titleFor(pathname)} — StudyLoop`;
  }, [pathname]);

  // The skeleton only appears if the route is actually slow. If the destination
  // commits first, or the pending timeout fires, this effect clears it.
  const ghostEligible =
    pending &&
    pendingTarget !== null &&
    rootPath(pendingTarget) !== rootPath(pathname);

  useEffect(() => {
    if (!ghostEligible || pendingTarget === null) return;
    const target = pendingTarget;
    const timer = setTimeout(() => setGhostPath(target), GHOST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ghostEligible, pendingTarget]);

  const showGhost =
    ghostPath !== null && ghostEligible && rootPath(ghostPath) !== rootPath(pathname);

  // Keep a shown ghost mounted for the fade-out, then drop it.
  useEffect(() => {
    if (ghostPath === null || showGhost) return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setGhostPath(null), reduced ? 0 : EXIT_DURATION.fade);
    return () => clearTimeout(timer);
  }, [ghostPath, showGhost]);

  useLayoutEffect(() => {
    ghostWasShown.current = showGhost;
  }, [showGhost]);

  const transition = useMemo<NavTransition>(() => ({ dir: nav.dir, id: nav.id }), [nav.dir, nav.id]);

  return (
    <NavDirectionContext.Provider value={transition}>
      <div className={`shell ${isAdmin ? "shell--admin" : ""}`}>
        <NavProgress active={pending} />
        <span className="sr-only" role="status" aria-live="polite">
          {pending && pendingTarget ? `Opening ${titleFor(pendingTarget)}` : ""}
        </span>
        {/* Toasts wrap the sheet provider: sheet content renders outside the
            provider's children, so the reverse order made useToast() a no-op. */}
        <ToastProvider>
          <SheetProvider pageRef={pageRef} routeKey={pathname}>
            <main className="view" ref={pageRef}>
              <div ref={viewRef}>{children}</div>
              {exit !== null ? (
                <div
                  key={exit.key}
                  className={`screen screen--${exit.dir}-out`}
                  aria-hidden="true"
                  inert
                  style={{
                    zIndex: exit.dir === "pop" ? 2 : 1,
                    pointerEvents: "none"
                  }}
                  dangerouslySetInnerHTML={{ __html: exit.html }}
                  ref={(node) => {
                    if (node) node.scrollTop = exit.scrollTop;
                  }}
                />
              ) : null}
              {ghostPath !== null ? (
                <RouteSkeleton path={ghostPath} leaving={!showGhost} />
              ) : null}
            </main>
            <TabBar />
          </SheetProvider>
        </ToastProvider>
      </div>
    </NavDirectionContext.Provider>
  );
}
