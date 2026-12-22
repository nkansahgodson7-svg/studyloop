"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import { Icon } from "@/components/ui/icons";

interface SheetApi {
  open: (node: ReactNode) => void;
  close: () => void;
  /** Pops one level of the stack; closes the sheet when already at the root. */
  back: () => void;
  /** 1 at the root sheet, 2+ for a sheet opened from another sheet. */
  depth: number;
}

interface SheetEntry {
  node: ReactNode;
  /** Forces a remount when the entry changes, so entry animations replay. */
  id: number;
  anim: "none" | "push" | "pop";
}

const SheetContext = createContext<SheetApi>({
  open: () => undefined,
  close: () => undefined,
  back: () => undefined,
  depth: 1
});

export function useSheet(): SheetApi {
  return useContext(SheetContext);
}

type DragMode = "none" | "dragging" | "settling";

/** How far down (as a fraction of the sheet height) counts as a close. */
const CLOSE_FRACTION = 0.25;
/** Minimum travel before a slow drag counts as "far enough". */
const CLOSE_MIN_PX = 72;
/** Downward velocity in px/ms that closes even after a short drag. */
const FLICK_VELOCITY = 0.55;
/** Time without a move after which the release is no longer a flick. */
const FLICK_WINDOW_MS = 120;
/** Settle-back duration; matches the `.is-settling` rules in globals.css. */
const SETTLE_MS = 180;
/** Closing animation duration; matches the base `.sheet-panel` rules. */
const CLOSE_MS = 260;

export function SheetProvider({
  children,
  pageRef,
  routeKey
}: {
  children: ReactNode;
  /** The page layer that steps back behind an open sheet (kept separate from tab bar/toasts). */
  pageRef?: RefObject<HTMLElement | null>;
  /** Changes on a route commit; an open sheet must not survive into the next screen. */
  routeKey?: string;
}) {
  const [stack, setStack] = useState<SheetEntry[]>([]);
  const entryId = useRef(0);
  const entry = stack[stack.length - 1] ?? null;
  const activeId = entry?.id ?? null;
  const [isOpen, setIsOpen] = useState(false);
  const [dragMode, setDragMode] = useState<DragMode>("none");
  const isOpenRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openFrame = useRef<number | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragModeRef = useRef<DragMode>("none");
  const cancelDragRef = useRef<(() => void) | null>(null);

  const updateDragMode = useCallback((next: DragMode) => {
    dragModeRef.current = next;
    setDragMode(next);
  }, []);

  const focusFirstControl = useCallback(() => {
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

  const clearDragVars = useCallback(() => {
    const root = rootRef.current;
    root?.style.removeProperty("--sheet-drag");
    root?.style.removeProperty("--sheet-progress");
    root?.parentElement?.style.removeProperty("--sheet-progress");
    pageRef?.current?.style.removeProperty("--sheet-progress");
  }, [pageRef]);

  const open = useCallback(
    (next: ReactNode) => {
      if (closeTimer.current) {
        clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      const id = ++entryId.current;
      // A sheet opened from inside another sheet goes on top of it and keeps
      // the focus saved from the element that opened the stack.
      if (isOpenRef.current) {
        cancelDragRef.current?.();
        setStack((current) => [...current, { node: next, id, anim: "push" }]);
        return;
      }
      if (openFrame.current !== null) {
        cancelAnimationFrame(openFrame.current);
        openFrame.current = null;
      }
      isOpenRef.current = true;
      lastFocused.current = document.activeElement as HTMLElement | null;
      updateDragMode("none");
      clearDragVars();
      setStack([{ node: next, id, anim: "none" }]);
      openFrame.current = requestAnimationFrame(() => {
        openFrame.current = null;
        if (!isOpenRef.current) return;
        void rootRef.current?.offsetWidth;
        setIsOpen(true);
      });
    },
    [clearDragVars, updateDragMode]
  );

  // Lazily loaded sheets (next/dynamic) render nothing on their first commit,
  // so a single animation-frame focus attempt ran before the panel existed and
  // left focus on the trigger button. Keep watching until the panel mounts.
  useEffect(() => {
    if (!isOpen) return;
    const root = rootRef.current;
    if (!root) return;
    const focusIfReady = () => {
      if (!root.querySelector(".sheet-panel")) return false;
      focusFirstControl();
      return true;
    };
    if (focusIfReady()) return;
    const observer = new MutationObserver(() => {
      if (focusIfReady()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [activeId, focusFirstControl, isOpen]);

  const close = useCallback(() => {
    if (openFrame.current !== null) {
      cancelAnimationFrame(openFrame.current);
      openFrame.current = null;
    }
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    isOpenRef.current = false;
    updateDragMode("none");
    setIsOpen(false);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setStack([]);
    }, CLOSE_MS);
  }, [updateDragMode]);

  const back = useCallback(() => {
    if (!isOpenRef.current) return;
    if (stack.length <= 1) {
      close();
      return;
    }
    cancelDragRef.current?.();
    const id = ++entryId.current;
    // Remount the parent with a new id so it slides back in from the left.
    setStack((current) => {
      const parent = current[current.length - 2];
      return parent ? [...current.slice(0, -2), { ...parent, id, anim: "pop" }] : current;
    });
  }, [close, stack.length]);

  // A sheet belongs to the screen that opened it. Close it before the next
  // route paints so it cannot sit over (or block) the incoming transition.
  const previousRoute = useRef(routeKey);
  useLayoutEffect(() => {
    if (previousRoute.current === routeKey) return;
    previousRoute.current = routeKey;
    if (isOpenRef.current) close();
  }, [close, routeKey]);

  // Step the page layer back while the sheet is open, and let it follow the
  // drag/settle state. Only `.view` is transformed; the tab bar and toasts are
  // siblings inside `.shell`, so they never move or jump.
  useLayoutEffect(() => {
    const page = pageRef?.current;
    if (!page) return;
    if (!isOpen) {
      page.classList.remove("is-sheet-stacked", "is-sheet-dragging", "is-sheet-settling");
      return;
    }
    page.classList.add("is-sheet-stacked");
    page.classList.toggle("is-sheet-dragging", dragMode === "dragging");
    page.classList.toggle("is-sheet-settling", dragMode === "settling");
  }, [dragMode, isOpen, pageRef]);

  // Runs after the closed classes are on both layers. focus() forces a style
  // recalculation, so doing this any earlier snaps a dragged sheet back to
  // fully open before it closes.
  useLayoutEffect(() => {
    if (isOpen) return;
    clearDragVars();
    lastFocused.current?.focus({ preventScroll: true });
    lastFocused.current = null;
  }, [clearDragVars, isOpen]);

  // Keep the page above the scrim until the close animation has also unmounted,
  // so it never dims mid-close.
  useLayoutEffect(() => {
    const page = pageRef?.current;
    if (!page) return;
    page.classList.toggle("is-sheet-layer", activeId !== null);
  }, [activeId, pageRef]);

  useEffect(
    () => () => {
      const page = pageRef?.current;
      page?.classList.remove(
        "is-sheet-layer",
        "is-sheet-stacked",
        "is-sheet-dragging",
        "is-sheet-settling"
      );
      page?.style.removeProperty("--sheet-progress");
    },
    [pageRef]
  );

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

  // Drag to dismiss: the handle, the header, or pulling down from a sheet body
  // that is scrolled to the top. The panel and the page behind share one
  // progress value so they travel together under the finger.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    interface DragState {
      panel: HTMLElement;
      startX: number;
      startY: number;
      lastY: number;
      lastTime: number;
      velocity: number;
      dy: number;
      height: number;
      dragging: boolean;
      pointerId: number | null;
      touchId: number | null;
    }

    let drag: DragState | null = null;

    const drawerIsDesktop = (panel: HTMLElement) =>
      panel.classList.contains("chat-drawer-panel") &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(min-width: 900px)").matches;

    const eligiblePanel = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null;
      const panel = root.querySelector<HTMLElement>(".sheet-panel");
      if (!panel) return null;
      // The desktop chat drawer is a side panel, not a bottom sheet: no
      // vertical drag gesture, and its X transition stays intact.
      if (drawerIsDesktop(panel)) return null;
      if (target.closest(".sheet__grab")) return panel;
      if (target.closest(".sheet__head") && !target.closest("button, a, input, textarea, select, [role='button'], [data-sheet-no-drag]")) {
        return panel;
      }
      const body = target.closest(".sheet__body");
      if (body && body.scrollTop <= 0) return panel;
      return null;
    };

    const applyDrag = (current: DragState, rawY: number) => {
      const dy = Math.max(0, rawY - current.startY);
      current.dy = dy;
      const progress = Math.min(1, dy / Math.max(1, current.height));
      root.style.setProperty("--sheet-drag", `${dy}px`);
      root.style.setProperty("--sheet-progress", String(progress));
      // The tab bar is a sibling of the page, so share progress on the shell.
      root.parentElement?.style.setProperty("--sheet-progress", String(progress));
      const page = pageRef?.current;
      page?.style.setProperty("--sheet-progress", String(progress));
    };

    const beginDrag = (current: DragState) => {
      if (current.dragging) return;
      current.dragging = true;
      current.height = current.panel.getBoundingClientRect().height || window.innerHeight * 0.5;
      if (settleTimer.current) {
        clearTimeout(settleTimer.current);
        settleTimer.current = null;
      }
      // Drop a finished or running swap animation for good; it would replay
      // once the drag ends.
      setStack((all) => all.map((sheet) => (sheet.anim === "none" ? sheet : { ...sheet, anim: "none" })));
      updateDragMode("dragging");
    };

    // A sheet pushed or popped mid-drag replaces the panel under the finger.
    cancelDragRef.current = () => {
      if (!drag) return;
      drag = null;
      clearDragVars();
      updateDragMode("none");
    };

    const finishDrag = (current: DragState, cancelled: boolean) => {
      if (!current.dragging) {
        drag = null;
        return;
      }
      const now = performance.now();
      const distanceThreshold = Math.max(CLOSE_MIN_PX, current.height * CLOSE_FRACTION);
      const flicked = now - current.lastTime < FLICK_WINDOW_MS && current.velocity > FLICK_VELOCITY;
      const farEnough = current.dy > distanceThreshold;
      drag = null;
      if (cancelled || (!farEnough && !flicked)) {
        // Settle back to the fully open position in 180ms.
        clearDragVars();
        updateDragMode("settling");
        if (settleTimer.current) clearTimeout(settleTimer.current);
        settleTimer.current = setTimeout(() => {
          settleTimer.current = null;
          if (dragModeRef.current === "settling") updateDragMode("none");
        }, SETTLE_MS);
        return;
      }
      // Let the close animation start from the dragged position: open and
      // dragging classes drop in the same commit, so the panel travels from
      // the finger's position to off-screen in 260ms.
      close();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (event.button !== 0 || drag) return;
      const panel = eligiblePanel(event.target);
      if (!panel) return;
      const now = performance.now();
      drag = {
        panel,
        startX: event.clientX,
        startY: event.clientY,
        lastY: event.clientY,
        lastTime: now,
        velocity: 0,
        dy: 0,
        height: panel.getBoundingClientRect().height || 1,
        dragging: false,
        pointerId: event.pointerId,
        touchId: null
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.dragging) {
        if (dy < -8 && Math.abs(dy) >= Math.abs(dx)) {
          drag = null;
          return;
        }
        if (dy < 6 || Math.abs(dx) > Math.abs(dy)) return;
        beginDrag(drag);
      }
      event.preventDefault();
      const now = performance.now();
      const dt = now - drag.lastTime;
      if (dt > 0) {
        const sample = (event.clientY - drag.lastY) / dt;
        drag.velocity = sample > 0 ? sample * 0.7 + drag.velocity * 0.3 : sample;
      }
      drag.lastY = event.clientY;
      drag.lastTime = now;
      applyDrag(drag, event.clientY);
    };

    const onPointerEnd = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const current = drag;
      finishDrag(current, event.type === "pointercancel");
    };

    const findTouch = (touchList: TouchList, id: number | null): Touch | null => {
      for (let index = 0; index < touchList.length; index += 1) {
        const touch = touchList[index];
        if (touch && (id === null || touch.identifier === id)) return touch;
      }
      return null;
    };

    const onTouchStart = (event: TouchEvent) => {
      if (drag) return;
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch) return;
      const panel = eligiblePanel(event.target);
      if (!panel) return;
      const now = performance.now();
      drag = {
        panel,
        startX: touch.clientX,
        startY: touch.clientY,
        lastY: touch.clientY,
        lastTime: now,
        velocity: 0,
        dy: 0,
        height: panel.getBoundingClientRect().height || 1,
        dragging: false,
        pointerId: null,
        touchId: touch.identifier
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!drag || drag.touchId === null) return;
      const touch = findTouch(event.touches, drag.touchId) ?? findTouch(event.changedTouches, drag.touchId);
      if (!touch) return;
      const dx = touch.clientX - drag.startX;
      const dy = touch.clientY - drag.startY;
      if (!drag.dragging) {
        // Let the body scroll up/down normally until the gesture is clearly a
        // downward pull from the top.
        if (dy < 6 || Math.abs(dx) > Math.abs(dy)) {
          if (dy < -6 || Math.abs(dx) > 8) drag = null;
          return;
        }
        if (event.cancelable) event.preventDefault();
        beginDrag(drag);
      }
      if (event.cancelable) event.preventDefault();
      const now = performance.now();
      const dt = now - drag.lastTime;
      if (dt > 0) {
        const sample = (touch.clientY - drag.lastY) / dt;
        drag.velocity = sample > 0 ? sample * 0.7 + drag.velocity * 0.3 : sample;
      }
      drag.lastY = touch.clientY;
      drag.lastTime = now;
      applyDrag(drag, touch.clientY);
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!drag || drag.touchId === null) return;
      if (!findTouch(event.changedTouches, drag.touchId)) return;
      const current = drag;
      finishDrag(current, event.type === "touchcancel");
    };

    root.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      cancelDragRef.current = null;
      root.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [clearDragVars, close, pageRef, updateDragMode]);

  return (
    <SheetContext.Provider value={{ open, close, back, depth: stack.length }}>
      <div
        ref={rootRef}
        className={`sheet-root${isOpen ? " is-open" : ""}${
          dragMode === "dragging" ? " is-dragging" : dragMode === "settling" ? " is-settling" : ""
        }`}
      >
        {entry !== null ? (
          <>
            <div className="sheet-scrim" onClick={close} />
            <div
              key={entry.id}
              className={`sheet-view${
                entry.anim === "push" ? " is-swapped" : entry.anim === "pop" ? " is-pop" : ""
              }`}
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
  const { close, back, depth } = useSheet();
  return (
    <div className={`sheet-panel ${className}`} role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
      <div className="sheet__grab" aria-hidden="true" />
      <div className="sheet__head">
        {depth > 1 ? (
          <button className="icon-btn" type="button" onClick={back} aria-label="Back">
            <Icon name="back" />
          </button>
        ) : null}
        <div className="grow">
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
