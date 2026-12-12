"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import { Icon } from "@/components/ui/icons";

interface SheetApi {
  open: (node: ReactNode) => void;
  close: () => void;
}

interface SheetEntry {
  node: ReactNode;
  /** Forces a remount when one sheet replaces another, so entry animations replay. */
  id: number;
  swapped: boolean;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  lastY: number;
  lastT: number;
  velocity: number;
  /** Raw finger displacement, used for the dismiss threshold. */
  dy: number;
  lateral: number;
  rotation: number;
  /** Entry generation at drag start; a newer sheet must not be closed by this drag. */
  sheetId: number;
  panel: HTMLElement;
  scrim: HTMLElement | null;
}

const SheetContext = createContext<SheetApi>({ open: () => undefined, close: () => undefined });

export function useSheet(): SheetApi {
  return useContext(SheetContext);
}

export function SheetProvider({ children }: { children: ReactNode }) {
  const [entry, setEntry] = useState<SheetEntry | null>(null);
  const [isOpen, setIsOpenState] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isOpenRef = useRef(false);
  const entryId = useRef(0);
  const openFrame = useRef(0);
  const dragRef = useRef<DragState | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const cancelDragRef = useRef<(() => void) | null>(null);
  const springRef = useRef<Animation | null>(null);

  const focusPanel = useCallback(() => {
    const panel = rootRef.current?.querySelector<HTMLElement>(".sheet-panel");
    if (!panel) return;
    // Checked in priority order: a selector list would return whichever
    // match comes first in the DOM, which is the header's close button.
    const priorities = [
      'input:not([type="file"]):not([type="hidden"]), textarea',
      ".kind.is-selected, .kind",
      // Confirm sheets land on Close, never on their destructive button.
      "button"
    ];
    let target: HTMLElement | null = null;
    for (const selector of priorities) {
      target = panel.querySelector<HTMLElement>(selector);
      if (target) break;
    }
    if (target) target.focus({ preventScroll: true });
  }, []);

  const open = useCallback((next: ReactNode) => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    springRef.current?.cancel();
    springRef.current = null;
    // A sheet opened from a drag or mid-swap would otherwise keep a detached panel.
    cancelDragRef.current?.();
    const id = ++entryId.current;
    if (isOpenRef.current) {
      // Same sheet stays mounted; a new id remounts it and plays the push-in.
      setEntry({ node: next, id, swapped: true });
      return;
    }
    lastFocused.current = document.activeElement as HTMLElement | null;
    setEntry({ node: next, id, swapped: false });
    // Mount closed first, then open on the next frame so the slide-up transition runs.
    const frame = ++openFrame.current;
    requestAnimationFrame(() => {
      if (openFrame.current !== frame) return;
      void rootRef.current?.offsetWidth;
      isOpenRef.current = true;
      setIsOpenState(true);
    });
  }, []);

  const close = useCallback(() => {
    openFrame.current += 1;
    cancelDragRef.current?.();
    springRef.current?.cancel();
    springRef.current = null;
    const panel = rootRef.current?.querySelector<HTMLElement>(".sheet-panel");
    if (panel) panel.style.transform = "";
    const scrim = rootRef.current?.querySelector<HTMLElement>(".sheet-scrim");
    if (scrim) scrim.style.opacity = "";

    isOpenRef.current = false;
    setIsOpenState(false);
    const focused = lastFocused.current;
    if (focused && typeof focused.focus === "function") focused.focus({ preventScroll: true });
    lastFocused.current = null;
    closeTimer.current = setTimeout(() => {
      setEntry(null);
      closeTimer.current = null;
    }, 320);
  }, []);

  // Focus the first meaningful control once the (possibly swapped) panel commits.
  const activeId = entry?.id ?? -1;
  useEffect(() => {
    if (!isOpen || activeId < 0) return;
    const frame = requestAnimationFrame(focusPanel);
    return () => cancelAnimationFrame(frame);
  }, [activeId, isOpen, focusPanel]);

  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = rootRef.current?.querySelector(".sheet-panel");
      if (!panel) return;
      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0] as HTMLElement;
      const last = nodes[nodes.length - 1] as HTMLElement;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, close]);

  // Drag-to-dismiss: pointerdown on the grab/head, then window-level tracking
  // so the panel keeps following the finger even outside its bounds.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReducedMotion = () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const cleanupWindow = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onCancel);
      dragCleanupRef.current = null;
    };

    const finishDrag = () => {
      cleanupWindow();
      const drag = dragRef.current;
      dragRef.current = null;
      root.classList.remove("is-dragging");
      if (!drag) return null;
      drag.panel.classList.remove("is-dragging");
      drag.panel.style.willChange = "";
      if (drag.scrim) drag.scrim.style.willChange = "";
      return drag;
    };

    const springBack = (drag: DragState) => {
      const { panel, scrim } = drag;
      if (scrim) scrim.style.opacity = "";
      if (prefersReducedMotion() || typeof panel.animate !== "function") {
        panel.style.transform = "";
        return;
      }
      const from = panel.style.transform || "translate3d(0, 0, 0)";
      const anim = panel.animate(
        [
          { transform: from, offset: 0 },
          {
            transform: `translate3d(${drag.lateral * 0.5}px, -6px, 0) rotate(${drag.rotation * 0.5}deg)`,
            offset: 0.58
          },
          { transform: "translate3d(0, 0, 0) rotate(0deg)", offset: 1 }
        ],
        { duration: 450, easing: "ease-out", fill: "forwards" }
      );
      springRef.current = anim;
      anim.finished
        .then(() => {
          if (springRef.current === anim) springRef.current = null;
          panel.style.transform = "";
          panel.style.willChange = "";
          anim.cancel();
        })
        .catch(() => undefined);
    };

    const dismiss = (drag: DragState) => {
      const { panel, scrim } = drag;
      if (prefersReducedMotion() || typeof panel.animate !== "function") {
        panel.style.transform = "";
        if (scrim) scrim.style.opacity = "";
        close();
        return;
      }
      const distance = Math.max(panel.offsetHeight, 1) + 40;
      const from = panel.style.transform || "translate3d(0, 0, 0)";
      const panelAnim = panel.animate(
        [
          { transform: from, opacity: 1 },
          {
            transform: `translate3d(${drag.lateral}px, ${distance}px, 0) rotate(${drag.rotation}deg)`,
            opacity: 0.85
          }
        ],
        { duration: 220, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }
      );
      const scrimAnim = scrim?.animate(
        [{ opacity: scrim.style.opacity || "1" }, { opacity: "0" }],
        { duration: 200, easing: "ease-in", fill: "forwards" }
      );
      const done = () => {
        if (root.isConnected && entryId.current === drag.sheetId) close();
      };
      if (scrimAnim) {
        void Promise.allSettled([panelAnim.finished, scrimAnim.finished]).then(done);
      } else {
        panelAnim.finished.then(done).catch(() => undefined);
      }
    };

    const release = (drag: DragState) => {
      // A tap on the header shouldn't bounce the whole sheet.
      if (Math.abs(drag.dy) < 3 && Math.abs(drag.lateral) < 0.4) {
        drag.panel.style.transform = "";
        if (drag.scrim) drag.scrim.style.opacity = "";
        return;
      }
      const dismissByDistance = drag.dy > 110;
      const dismissByVelocity = drag.velocity > 0.7 && drag.dy > 24;
      if (dismissByDistance || dismissByVelocity) dismiss(drag);
      else springBack(drag);
    };

    function onMove(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const rawDy = event.clientY - drag.startY;
      const rawDx = event.clientX - drag.startX;
      const down = Math.max(0, rawDy);
      // 1:1 downward; pulling up is rubber-banded and capped so it still feels alive.
      const dy = rawDy >= 0 ? rawDy : Math.max(rawDy * 0.22, -28);
      drag.dy = rawDy;
      drag.lateral = Math.max(-10, Math.min(10, rawDx * 0.12));
      drag.rotation = Math.max(-1.5, Math.min(1.5, rawDx * 0.02));

      const now = performance.now();
      const dt = now - drag.lastT;
      if (dt > 0) {
        const instant = (event.clientY - drag.lastY) / dt;
        drag.velocity = drag.velocity * 0.6 + instant * 0.4;
        drag.lastY = event.clientY;
        drag.lastT = now;
      }

      drag.panel.style.transform = `translate3d(${drag.lateral}px, ${dy}px, 0) rotate(${drag.rotation}deg)`;
      if (drag.scrim) {
        drag.scrim.style.opacity = String(Math.max(0.35, 1 - (down / 320) * 0.65));
      }
      event.preventDefault();
    }

    function onRelease(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const now = performance.now();
      const dt = now - drag.lastT;
      if (dt > 0 && dt < 120) {
        const instant = (event.clientY - drag.lastY) / dt;
        drag.velocity = drag.velocity * 0.5 + instant * 0.5;
      } else if (dt >= 120) {
        // Finger rested before lifting: don't dismiss on a stale flick.
        drag.velocity = 0;
      }
      finishDrag();
      release(drag);
    }

    function onCancel(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      finishDrag();
      springBack(drag);
    }

    function onPointerDown(event: PointerEvent) {
      if (event.button !== 0 || !event.isPrimary) return;
      // Re-read through the ref: the outer const is widened inside this hoisted handler.
      const rootEl = rootRef.current;
      if (!rootEl || dragRef.current || !rootEl.classList.contains("is-open")) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const panel = target.closest<HTMLElement>(".sheet-panel");
      if (!panel) return;
      const handle = target.closest<HTMLElement>(".sheet__grab, .sheet__head");
      if (!handle || !panel.contains(handle)) return;
      // Controls in the head keep their own tap/click behaviour.
      if (target.closest("button, a, input, textarea, select, [role='button'], [data-sheet-no-drag]")) {
        return;
      }

      springRef.current?.cancel();
      springRef.current = null;

      const scrim = rootEl.querySelector<HTMLElement>(".sheet-scrim");
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastY: event.clientY,
        lastT: performance.now(),
        velocity: 0,
        dy: 0,
        lateral: 0,
        rotation: 0,
        sheetId: entryId.current,
        panel,
        scrim
      };
      rootEl.classList.add("is-dragging");
      panel.classList.add("is-dragging");
      panel.style.willChange = "transform";
      if (scrim) scrim.style.willChange = "opacity";
      // Cancel a still-running swap animation for good; re-enabling it after the
      // drag would replay the push-in.
      setEntry((current) => (current && current.swapped ? { ...current, swapped: false } : current));
      event.preventDefault();
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onRelease);
      window.addEventListener("pointercancel", onCancel);
      dragCleanupRef.current = cleanupWindow;
    }

    cancelDragRef.current = () => {
      const drag = dragRef.current;
      if (!drag) return;
      finishDrag();
      drag.panel.style.transform = "";
      if (drag.scrim) drag.scrim.style.opacity = "";
    };

    root.addEventListener("pointerdown", onPointerDown);
    return () => {
      root.removeEventListener("pointerdown", onPointerDown);
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      cancelDragRef.current = null;
      dragRef.current = null;
      springRef.current?.cancel();
      springRef.current = null;
    };
  }, [close]);

  return (
    <SheetContext.Provider value={{ open, close }}>
      <div ref={rootRef} className={`sheet-root ${isOpen ? "is-open" : ""}`}>
        {entry !== null ? (
          <>
            <div className="sheet-scrim" onClick={close} />
            <div
              className={`sheet-view ${entry.swapped ? "is-swapped" : ""}`}
              key={entry.id}
              onAnimationEnd={(event) => {
                if (event.animationName !== "sheetSwapIn") return;
                const panel = event.target;
                if (!(panel instanceof HTMLElement) || !panel.classList.contains("sheet-panel")) return;
                const id = entry.id;
                setEntry((current) =>
                  current && current.id === id && current.swapped
                    ? { ...current, swapped: false }
                    : current
                );
              }}
            >
              {entry.node}
            </div>
          </>
        ) : null}
      </div>
      {children}
    </SheetContext.Provider>
  );
}

export function SheetFrame({
  title,
  sub,
  body,
  foot,
  formId,
  onSubmit,
  className = ""
}: {
  title: ReactNode;
  sub?: ReactNode;
  body: ReactNode;
  foot?: ReactNode;
  formId?: string;
  onSubmit?: (data: FormData) => void;
  className?: string;
}) {
  const { close } = useSheet();
  return (
    <div className={`sheet-panel ${className}`} role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
      <div className="sheet__grab" aria-hidden="true" />
      <div className="sheet__head">
        <div>
          <h2 className="sheet__title" id="sheetTitle">
            {title}
          </h2>
          {sub ? <p className="sheet__sub">{sub}</p> : null}
        </div>
        <button className="icon-btn" type="button" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      {formId ? (
        <form
          className="sheet__body"
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            if (onSubmit) onSubmit(new FormData(event.currentTarget));
          }}
        >
          {body}
        </form>
      ) : (
        <div className="sheet__body">{body}</div>
      )}
      <div className="sheet__foot">{foot}</div>
    </div>
  );
}
