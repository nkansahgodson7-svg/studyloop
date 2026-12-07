"use client";

import { useState } from "react";
import { AnimatePresence, m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { Icon } from "@/components/ui/icons";
import { inline } from "@/components/chat/Markdown";
import { Btn, Figure, RichText, fade, spring, useTr } from "./primitives";

const LETTERS = "ABCDE";

/** Self-check: pick an answer, get immediate feedback and the reasoning, try again. */
export default function Quiz({ spec }: { spec: SpecOf<"quiz"> }) {
  const tr = useTr();
  const [picked, setPicked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const done = picked !== null;
  const right = picked === spec.answer;

  return (
    <Figure kind="quiz" title={spec.title ?? "Check yourself"} caption={spec.caption}>
      <div className="g-quiz__q">
        <RichText text={spec.question} />
      </div>
      <div className="g-quiz__options" role="radiogroup" aria-label="Answer options">
        {spec.options.map((option, i) => {
          const state = !done ? "" : i === spec.answer ? "is-right" : i === picked ? "is-wrong" : "is-dim";
          return (
            <m.button
              key={`${attempt}-${i}`}
              type="button"
              role="radio"
              aria-checked={picked === i}
              disabled={done}
              className={`g-quiz__opt ${state}`}
              onClick={() => setPicked(i)}
              initial={{ opacity: 0, y: 6 }}
              animate={state === "is-wrong" ? { opacity: 1, y: 0, x: [0, -6, 6, -4, 4, 0] } : { opacity: state === "is-dim" ? 0.5 : 1, y: 0, x: 0 }}
              transition={tr(state === "is-wrong" ? { duration: 0.4 } : { ...spring, delay: attempt === 0 && !done ? i * 0.04 : 0 })}
              whileHover={done ? undefined : { y: -1 }}
              whileTap={done ? undefined : { scale: 0.98 }}
            >
              <span className="g-quiz__letter">{state === "is-right" ? <Icon name="check" size={14} /> : state === "is-wrong" ? <Icon name="close" size={13} /> : LETTERS[i]}</span>
              <span className="g-quiz__text">{inline(option, `o${i}`)}</span>
            </m.button>
          );
        })}
      </div>
      <AnimatePresence initial={false}>
        {done ? (
          <m.div
            key="feedback"
            className={right ? "g-quiz__feedback is-right" : "g-quiz__feedback is-wrong"}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={tr(fade)}
            aria-live="polite"
          >
            <div className="g-quiz__feedback-inner">
              <strong>{right ? "Correct." : `Not quite — the answer is ${LETTERS[spec.answer]}.`}</strong>
              <RichText text={spec.explanation} />
              <div>
                <Btn
                  onClick={() => {
                    setPicked(null);
                    setAttempt((a) => a + 1);
                  }}
                >
                  <Icon name="reset" size={15} /> Try again
                </Btn>
              </div>
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </Figure>
  );
}
