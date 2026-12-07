"use client";

import { useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { inline } from "@/components/chat/Markdown";
import { Btn, Figure, RichText, StepControls, TeX, fade, spring, useStepper, useTr } from "./primitives";

type Step = SpecOf<"steps">["steps"][number];

function StepBody({ step }: { step: Step }) {
  return (
    <>
      {step.body ? <RichText text={step.body} /> : null}
      {step.math ? <TeX tex={step.math} /> : null}
    </>
  );
}

/** A worked solution: one step at a time with direction-aware transitions, or all at once to review. */
export default function Steps({ spec }: { spec: SpecOf<"steps"> }) {
  const tr = useTr();
  const stepper = useStepper(spec.steps.length);
  const [all, setAll] = useState(false);
  const previous = useRef(0);
  const direction = stepper.index >= previous.current ? 1 : -1;
  previous.current = stepper.index;
  const step = spec.steps[stepper.index] as Step;

  return (
    <Figure
      kind="steps"
      title={spec.title}
      caption={spec.caption}
      onKeyDown={all ? undefined : stepper.onKeyDown}
      footer={all ? null : <StepControls stepper={stepper} playable={false} />}
    >
      <div className="g-steps__bar">
        <ol className="g-steps__dots" aria-label="Steps">
          {spec.steps.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                className={i === stepper.index && !all ? "g-steps__dot is-current" : i < stepper.index || all ? "g-steps__dot is-done" : "g-steps__dot"}
                aria-current={i === stepper.index && !all ? "step" : undefined}
                aria-label={`Step ${i + 1}: ${s.title}`}
                onClick={() => {
                  setAll(false);
                  stepper.setIndex(i);
                }}
              >
                {i + 1}
              </button>
            </li>
          ))}
        </ol>
        <Btn onClick={() => setAll((v) => !v)} pressed={all}>
          {all ? "One at a time" : "Show all"}
        </Btn>
      </div>

      {all ? (
        <ol className="g-steps__list">
          {spec.steps.map((s, i) => (
            <m.li key={i} className="g-steps__item" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={tr({ ...fade, delay: i * 0.05 })}>
              <span className="g-steps__num">{i + 1}</span>
              <div className="g-steps__content">
                <h4 className="g-steps__title">{inline(s.title, `st${i}`)}</h4>
                <StepBody step={s} />
              </div>
            </m.li>
          ))}
        </ol>
      ) : (
        <div className="g-steps__stage" aria-live="polite">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <m.div
              key={stepper.index}
              className="g-steps__card"
              custom={direction}
              initial={{ opacity: 0, x: 18 * direction }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 * direction }}
              transition={tr(spring)}
            >
              <span className="g-steps__eyebrow">Step {stepper.index + 1}</span>
              <h4 className="g-steps__title">{inline(step.title, "cur")}</h4>
              <StepBody step={step} />
            </m.div>
          </AnimatePresence>
        </div>
      )}
    </Figure>
  );
}
