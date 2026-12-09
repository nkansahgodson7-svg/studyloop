"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { binarySearchFrames, inRange, type SearchFrame } from "@/lib/genui/binary-search";
import { Figure, RichText, StepControls, fade, formatNum, spring, useStepper, useTr } from "./primitives";

const at = (i: number, n: number) => `${((i + 0.5) / n) * 100}%`;

function Pointer({ name, index, n, lane }: { name: string; index: number; n: number; lane: "top" | "low" | "high" }) {
  const tr = useTr();
  const visible = index >= 0 && index < n;
  return (
    <m.div
      className={`g-bs__ptr g-bs__ptr--${lane}`}
      initial={false}
      animate={{ left: at(Math.min(Math.max(index, 0), n - 1), n), opacity: visible ? 1 : 0 }}
      transition={tr(spring)}
      aria-hidden="true"
    >
      {lane === "top" ? (
        <>
          <span className="g-bs__tag">{name}</span>
          <span className="g-bs__tick" />
        </>
      ) : (
        <>
          <span className="g-bs__tick" />
          <span className="g-bs__tag">{name}</span>
        </>
      )}
    </m.div>
  );
}

function cellState(frame: SearchFrame, i: number): string {
  if (frame.status === "found" && frame.mid === i) return "found";
  if (frame.mid === i) return frame.discard ? "mid is-discard" : "mid";
  if (frame.discard && i >= frame.discard[0] && i <= frame.discard[1]) return "discard";
  return inRange(frame, i) || frame.status === "start" ? "live" : "out";
}

export default function BinarySearch({ spec }: { spec: SpecOf<"binary-search"> }) {
  const tr = useTr();
  const { array } = spec;
  const [target, setTarget] = useState(spec.target);
  const frames = useMemo(() => binarySearchFrames(array, target), [array, target]);
  const stepper = useStepper(frames.length);
  const frame = frames[stepper.index] as SearchFrame;
  const n = array.length;
  const showRange = frame.status === "compare" || frame.status === "start";
  const digits = Math.max(...array.map((v) => formatNum(v).length));
  const scroller = useRef<HTMLDivElement>(null);

  // On narrow screens the strip scrolls; keep the cell being compared in view.
  useEffect(() => {
    const box = scroller.current;
    if (!box || frame.mid === null || box.scrollWidth <= box.clientWidth) return;
    const cell = box.querySelectorAll<HTMLElement>(".g-bs__cell")[frame.mid];
    if (!cell) return;
    const left = cell.offsetLeft + cell.offsetWidth / 2 - box.clientWidth / 2;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [frame.mid]);

  const comparisons = frames.slice(1, stepper.index + 1).filter((f) => f.mid !== null).length;

  function pick(value: number) {
    setTarget(value);
    stepper.reset();
  }

  const status =
    frame.status === "found" ? "Found" : frame.status === "not-found" ? "Not found" : frame.status === "start" ? "Ready" : "Comparing";

  return (
    <Figure
      kind="bs"
      title={spec.title ?? `Binary search for ${formatNum(target)}`}
      caption={spec.caption}
      onKeyDown={stepper.onKeyDown}
      footer={<StepControls stepper={stepper} />}
    >
      <div className="g-bs__meta">
        <span className="g-chip">
          Target <strong>{formatNum(target)}</strong>
        </span>
        <span className="g-chip g-chip--quiet">
          Comparisons <strong>{comparisons}</strong>
        </span>
        <span className="g-bs__hint">Tap a number to search for it</span>
      </div>

      <div className="g-bs__scroller" ref={scroller}>
      <div className="g-bs__track" style={{ "--n": n, "--digits": digits } as React.CSSProperties}>
        <div className="g-bs__lane g-bs__lane--top">
          <AnimatePresence>
            {frame.mid !== null ? <Pointer key="mid" name="mid" index={frame.mid} n={n} lane="top" /> : null}
          </AnimatePresence>
        </div>

        <div className="g-bs__cells-wrap">
          <m.div
            className="g-bs__range"
            initial={false}
            animate={{
              left: `${(Math.max(frame.low, 0) / n) * 100}%`,
              width: `${(Math.max(0, Math.min(frame.high, n - 1) - Math.max(frame.low, 0) + 1) / n) * 100}%`,
              opacity: showRange && frame.low <= frame.high ? 1 : 0
            }}
            transition={tr(spring)}
            aria-hidden="true"
          />
          <ol className="g-bs__cells" aria-label="Sorted array">
            {array.map((value, i) => {
              const state = cellState(frame, i);
              return (
                <li key={i} className="g-bs__slot">
                  <m.button
                    type="button"
                    className={`g-bs__cell is-${state}`}
                    onClick={() => pick(value)}
                    aria-label={`Index ${i}, value ${formatNum(value)}${state === "out" ? ", eliminated" : ""}${state === "mid" ? ", being compared" : ""}${state === "found" ? ", found" : ""}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{
                      opacity: state === "out" ? 0.38 : 1,
                      y: state === "mid" || state === "found" ? -3 : 0,
                      scale: state === "out" ? 0.92 : state === "found" ? 1.06 : 1
                    }}
                    transition={tr({ ...spring, delay: stepper.index === 0 ? i * 0.025 : 0 })}
                    whileTap={{ scale: 0.9 }}
                  >
                    {formatNum(value)}
                  </m.button>
                  <span className="g-bs__idx">{i}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="g-bs__lane g-bs__lane--low">
          <Pointer name="low" index={frame.low} n={n} lane="low" />
        </div>
        <div className="g-bs__lane g-bs__lane--high">
          <Pointer name="high" index={frame.high} n={n} lane="high" />
        </div>
      </div>
      </div>

      <div className={`g-explain is-${frame.status}`} aria-live="polite">
        <span className="g-explain__badge">{status}</span>
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={`${target}-${stepper.index}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={tr(fade)}
          >
            <RichText text={frame.message} />
          </m.div>
        </AnimatePresence>
      </div>
    </Figure>
  );
}
