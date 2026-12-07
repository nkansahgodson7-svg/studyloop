"use client";

import { useState } from "react";
import { m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { inline } from "@/components/chat/Markdown";
import { Figure, fade, useTr } from "./primitives";

/** Comparison table; tap a column to focus it. Becomes labelled cards on narrow screens. */
export default function Compare({ spec }: { spec: SpecOf<"compare"> }) {
  const tr = useTr();
  const [focus, setFocus] = useState<number | null>(null);
  const cls = (c: number) => (focus === null ? undefined : focus === c ? "is-focus" : "is-faded");
  return (
    <Figure kind="compare" title={spec.title} caption={spec.caption}>
      <table className="g-table">
        <thead>
          <tr>
            {spec.columns.map((column, c) => (
              <th key={c} scope="col" className={cls(c)}>
                {c === 0 ? (
                  inline(column, `h${c}`)
                ) : (
                  <button type="button" className="g-table__colbtn" aria-pressed={focus === c} onClick={() => setFocus(focus === c ? null : c)}>
                    {inline(column, `h${c}`)}
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((row, r) => (
            <m.tr key={r} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={tr({ ...fade, delay: r * 0.04 })}>
              {row.map((cell, c) =>
                c === 0 ? (
                  <th key={c} scope="row" className={cls(c)}>
                    {inline(cell, `r${r}c${c}`)}
                  </th>
                ) : (
                  <td key={c} className={cls(c)} data-label={spec.columns[c]}>
                    {inline(cell, `r${r}c${c}`)}
                  </td>
                )
              )}
            </m.tr>
          ))}
        </tbody>
      </table>
    </Figure>
  );
}
