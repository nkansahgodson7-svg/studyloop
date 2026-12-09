"use client";

import { useState } from "react";
import { m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { Figure, formatTick, formatValue, niceTicks, softSpring, useWidth, useTr } from "./primitives";

const SERIES = ["var(--brand)", "#c2410c", "#3b6e91"];
const PAD = { top: 16, right: 12, bottom: 30, left: 44 };

/** Bar or line chart drawn at real pixel size: grows in on entry, hover or tap a column for exact values. */
export default function Chart({ spec }: { spec: SpecOf<"chart"> }) {
  const tr = useTr();
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = Math.round(Math.min(320, Math.max(220, width * 0.55)));
  const all = spec.series.flatMap((s) => s.values);
  // Bars must start at zero to be honest; lines can zoom to the data.
  const lo = spec.kind === "bar" ? Math.min(0, ...all) : Math.min(...all);
  const hi = spec.kind === "bar" ? Math.max(0, ...all) : Math.max(...all);
  const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 5, true);
  const ymin = ticks[0] as number;
  const ymax = ticks.at(-1) as number;
  const n = spec.labels.length;
  const plotW = width - PAD.left - PAD.right;
  const band = plotW / n;
  const sy = (v: number) => PAD.top + (1 - (v - ymin) / (ymax - ymin || 1)) * (height - PAD.top - PAD.bottom);
  const cx = (i: number) => PAD.left + band * (i + 0.5);
  // Thin out x labels so they never collide.
  const every = Math.max(1, Math.ceil((n * 56) / plotW));
  const unit = spec.unit ? ` ${spec.unit}` : "";
  const groupW = Math.min(band * 0.72, 30 * spec.series.length + 8);
  const barW = groupW / spec.series.length;

  return (
    <Figure kind="chart" title={spec.title} caption={spec.caption}>
      {spec.series.length > 1 ? (
        <div className="g-legend">
          {spec.series.map((s, i) => (
            <span key={s.name} className="g-legend__item">
              <span className="g-legend__swatch" style={{ background: SERIES[i] }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      <div ref={box} className="g-chart__canvas">
        <svg width={width} height={height} role="img" aria-label={`${spec.kind} chart of ${spec.series.map((s) => s.name).join(", ")}`} onPointerLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} className={t === 0 || t === ymin ? "g-axis" : "g-grid"} />
              <text x={PAD.left - 8} y={sy(t) + 4} textAnchor="end" className="g-tick">{formatTick(t)}</text>
            </g>
          ))}
          {spec.labels.map((label, i) =>
            i % every === 0 ? (
              <text key={label + i} x={cx(i)} y={height - PAD.bottom + 18} textAnchor="middle" className="g-tick">
                {label.length > 10 ? `${label.slice(0, 9)}…` : label}
              </text>
            ) : null
          )}
          {hover !== null ? <rect x={PAD.left + band * hover} y={PAD.top} width={band} height={height - PAD.top - PAD.bottom} className="g-chart__hoverband" /> : null}

          {spec.kind === "bar"
            ? spec.series.map((s, si) =>
                s.values.map((v, i) => {
                  const x = cx(i) - groupW / 2 + si * barW;
                  const y = sy(Math.max(v, 0));
                  const h = Math.abs(sy(v) - sy(0));
                  return (
                    <m.rect
                      key={`${si}-${i}`}
                      x={x + 1}
                      width={Math.max(2, barW - 2)}
                      rx={Math.min(4, barW / 4)}
                      fill={SERIES[si]}
                      initial={{ y: sy(0), height: 0 }}
                      animate={{ y, height: h, opacity: hover === null || hover === i ? 1 : 0.45 }}
                      transition={tr({ ...softSpring, delay: i * 0.035 + si * 0.05 })}
                    />
                  );
                })
              )
            : spec.series.map((s, si) => {
                const d = s.values.map((v, i) => `${i === 0 ? "M" : "L"}${cx(i).toFixed(1)},${sy(v).toFixed(1)}`).join("");
                return (
                  <g key={s.name}>
                    <m.path d={d} fill="none" stroke={SERIES[si]} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={tr({ duration: 1, ease: [0.22, 0.61, 0.36, 1], delay: si * 0.15 })} />
                    {s.values.map((v, i) => (
                      <m.circle key={i} cx={cx(i)} cy={sy(v)} fill="var(--surface)" stroke={SERIES[si]} strokeWidth={2} initial={{ r: 0 }} animate={{ r: hover === i ? 5.5 : 3.5 }} transition={tr({ ...softSpring, delay: hover === null ? 0.5 + i * 0.03 : 0 })} />
                    ))}
                  </g>
                );
              })}

          {spec.labels.map((_, i) => (
            <rect key={`hit${i}`} x={PAD.left + band * i} y={PAD.top} width={band} height={height - PAD.top - PAD.bottom} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null ? (
          <div className="g-tip" style={{ left: Math.max(4, Math.min(cx(hover) + 10, width - 150)), top: 8 }}>
            <strong>{spec.labels[hover]}</strong>
            {spec.series.map((s, si) => (
              <div key={s.name} className="g-tip__row">
                <span className="g-legend__swatch" style={{ background: SERIES[si] }} />
                {spec.series.length > 1 ? `${s.name}: ` : ""}
                {formatValue(s.values[hover] as number)}
                {unit}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </Figure>
  );
}
