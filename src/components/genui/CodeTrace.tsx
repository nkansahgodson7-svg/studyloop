"use client";

import { AnimatePresence, m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { Figure, RichText, StepControls, fade, spring, useStepper, useTr } from "./primitives";

const LINE = 22;

/** Step through code: the current line glides to place, variables flash when they change. */
export default function CodeTrace({ spec }: { spec: SpecOf<"code-trace"> }) {
  const tr = useTr();
  const stepper = useStepper(spec.steps.length);
  const lines = spec.code.replace(/\s+$/, "").split("\n");
  const step = spec.steps[stepper.index] as SpecOf<"code-trace">["steps"][number];
  const before = stepper.index > 0 ? spec.steps[stepper.index - 1]?.vars ?? {} : {};
  const vars = Object.entries(step.vars ?? {});

  return (
    <Figure kind="code" title={spec.title} caption={spec.caption} onKeyDown={stepper.onKeyDown} footer={<StepControls stepper={stepper} />}>
      <div className="g-code">
        <div className="g-code__src">
          <div className="g-code__lang">{spec.language}</div>
          <div className="g-code__scroll">
            <div className="g-code__lines" style={{ "--line": `${LINE}px` } as React.CSSProperties}>
              <m.div className="g-code__marker" initial={false} animate={{ y: (step.line - 1) * LINE }} transition={tr(spring)} aria-hidden="true" />
              {lines.map((text, i) => (
                <div key={i} className={i + 1 === step.line ? "g-code__line is-current" : "g-code__line"} aria-current={i + 1 === step.line ? "step" : undefined}>
                  <span className="g-code__no">{i + 1}</span>
                  <code>{text || " "}</code>
                </div>
              ))}
            </div>
          </div>
        </div>
        {vars.length > 0 ? (
          <dl className="g-code__vars" aria-label="Variables">
            {vars.map(([name, value]) => {
              const changed = before[name] !== value;
              return (
                <div key={name} className="g-code__var">
                  <dt>{name}</dt>
                  <m.dd
                    key={`${name}-${String(value)}`}
                    initial={changed ? { backgroundColor: "rgba(246, 231, 185, 1)", scale: 1.06 } : false}
                    animate={{ backgroundColor: "rgba(246, 231, 185, 0)", scale: 1 }}
                    transition={tr({ duration: 0.9 })}
                  >
                    {String(value)}
                  </m.dd>
                </div>
              );
            })}
          </dl>
        ) : null}
      </div>
      <div className="g-explain is-compare" aria-live="polite">
        <span className="g-explain__badge">Line {step.line}</span>
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={stepper.index} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={tr(fade)}>
            <RichText text={step.note} />
          </m.div>
        </AnimatePresence>
      </div>
    </Figure>
  );
}
