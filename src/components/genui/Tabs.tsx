"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { Icon } from "@/components/ui/icons";
import { inline } from "@/components/chat/Markdown";
import { Figure, RichText, fade, spring, useTr } from "./primitives";

export function Tabs({ spec }: { spec: SpecOf<"tabs"> }) {
  const tr = useTr();
  const [active, setActive] = useState(0);
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKey(event: KeyboardEvent) {
    const n = spec.tabs.length;
    const next = event.key === "ArrowRight" ? (active + 1) % n : event.key === "ArrowLeft" ? (active - 1 + n) % n : event.key === "Home" ? 0 : event.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(next);
    buttons.current[next]?.focus();
  }

  return (
    <Figure kind="tabs" title={spec.title} caption={spec.caption}>
      <div className="g-tabs__list" role="tablist" onKeyDown={onKey}>
        {spec.tabs.map((tab, i) => (
          <button
            key={i}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-t${i}`}
            aria-selected={active === i}
            aria-controls={`${id}-p`}
            tabIndex={active === i ? 0 : -1}
            className={active === i ? "g-tabs__tab is-active" : "g-tabs__tab"}
            onClick={() => setActive(i)}
          >
            {inline(tab.label, `tl${i}`)}
            {active === i ? <m.span layoutId={`${id}-line`} className="g-tabs__line" transition={tr(spring)} /> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-p`} aria-labelledby={`${id}-t${active}`} className="g-tabs__panel">
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={active} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={tr(fade)}>
            <RichText text={(spec.tabs[active] as { body: string }).body} />
          </m.div>
        </AnimatePresence>
      </div>
    </Figure>
  );
}

export function Accordion({ spec }: { spec: SpecOf<"accordion"> }) {
  const tr = useTr();
  const [open, setOpen] = useState<number | null>(spec.items.length === 1 ? 0 : null);
  const id = useId();
  return (
    <Figure kind="accordion" title={spec.title} caption={spec.caption}>
      <div className="g-acc">
        {spec.items.map((item, i) => {
          const isOpen = open === i;
          return (
            <div key={i} className={isOpen ? "g-acc__item is-open" : "g-acc__item"}>
              <button
                type="button"
                className="g-acc__head"
                aria-expanded={isOpen}
                aria-controls={`${id}-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
              >
                <span>{inline(item.title, `a${i}`)}</span>
                <m.span className="g-acc__chev" animate={{ rotate: isOpen ? 90 : 0 }} transition={tr(spring)}>
                  <Icon name="chevron" size={16} />
                </m.span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen ? (
                  <m.div
                    id={`${id}-${i}`}
                    key="body"
                    className="g-acc__body"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={tr(fade)}
                  >
                    <div className="g-acc__inner">
                      <RichText text={item.body} />
                    </div>
                  </m.div>
                ) : null}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </Figure>
  );
}
