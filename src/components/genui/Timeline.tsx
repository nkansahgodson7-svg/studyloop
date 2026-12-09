"use client";

import { useState } from "react";
import { m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { inline } from "@/components/chat/Markdown";
import { Figure, RichText, fade, spring, useTr } from "./primitives";

/** Vertical timeline that draws itself in; tap an event to focus it. */
export default function Timeline({ spec }: { spec: SpecOf<"timeline"> }) {
  const tr = useTr();
  const [active, setActive] = useState<number | null>(null);
  return (
    <Figure kind="timeline" title={spec.title} caption={spec.caption}>
      <ol className="g-tl">
        <m.span className="g-tl__rail" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={tr({ duration: 0.7, ease: [0.22, 0.61, 0.36, 1] })} aria-hidden="true" />
        {spec.events.map((event, i) => {
          const isActive = active === i;
          return (
            <m.li
              key={i}
              className={isActive ? "g-tl__item is-active" : active === null ? "g-tl__item" : "g-tl__item is-dim"}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={tr({ ...fade, delay: 0.1 + i * 0.07 })}
            >
              <m.span className="g-tl__dot" animate={{ scale: isActive ? 1.25 : 1 }} transition={tr(spring)} aria-hidden="true" />
              <button type="button" className="g-tl__card" aria-pressed={isActive} onClick={() => setActive(isActive ? null : i)}>
                <span className="g-tl__when">{inline(event.when, `w${i}`)}</span>
                <span className="g-tl__title">{inline(event.title, `t${i}`)}</span>
                {event.body ? <RichText text={event.body} className="g-tl__body" /> : null}
              </button>
            </m.li>
          );
        })}
      </ol>
    </Figure>
  );
}
