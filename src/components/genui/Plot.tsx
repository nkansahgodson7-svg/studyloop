"use client";

import { useId, useMemo, useState, type PointerEvent } from "react";
import { m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { compileExpr } from "@/lib/genui/expr";
import { Figure, Slider, formatNum, niceTicks, useWidth, useTr } from "./primitives";

const PAD = { top: 14, right: 16, bottom: 28, left: 40 };

/** Plot of y = f(x) with live parameter sliders; the app samples the curve, so it is always exact. */
export default function Plot({ spec }: { spec: SpecOf<"plot"> }) {
  const tr = useTr();
  const [values, setValues] = useState(() => Object.fromEntries(spec.params.map((p) => [p.name, p.value])));
  const [hover, setHover] = useState<number | null>(null);
  const [box, width] = useWidth<HTMLDivElement>();
  const clipId = `g-clip-${useId().replace(/:/g, "")}`;
  const height = Math.round(Math.min(360, Math.max(220, width * 0.62)));

  const compiled = useMemo(() => {
    try {
      return { fn: compileExpr(spec.expr, spec.params.map((p) => p.name)), error: null };
    } catch (error) {
      return { fn: null, error: (error as Error).message };
    }
  }, [spec.expr, spec.params]);

  const [x0, x1] = spec.x;
  const [y0, y1] = spec.y ?? [x0, x1];
  const sx = (x: number) => PAD.left + ((x - x0) / (x1 - x0)) * (width - PAD.left - PAD.right);
  const sy = (y: number) => PAD.top + (1 - (y - y0) / (y1 - y0)) * (height - PAD.top - PAD.bottom);
  const f = (x: number) => (compiled.fn ? compiled.fn({ ...values, x }) : NaN);

  const path = useMemo(() => {
    if (!compiled.fn) return "";
    const samples = 320;
    const span = y1 - y0;
    let d = "";
    let pen = false;
    let lastY = 0;
    for (let i = 0; i <= samples; i += 1) {
      const x = x0 + ((x1 - x0) * i) / samples;
      const y = compiled.fn({ ...values, x });
      // Lift the pen on gaps (sqrt of negatives) and asymptotes (huge jumps, e.g. tan).
      if (!Number.isFinite(y) || Math.abs(y - y0) > span * 6 || Math.abs(y - y1) > span * 6) {
        pen = false;
        continue;
      }
      if (pen && Math.abs(y - lastY) > span * 1.5) pen = false;
      d += `${pen ? "L" : "M"}${sx(x).toFixed(1)},${sy(Math.max(y0 - span, Math.min(y1 + span, y))).toFixed(1)}`;
      pen = true;
      lastY = y;
    }
    return d;
    // sx/sy depend on width/height, captured through them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compiled.fn, values, x0, x1, y0, y1, width, height]);

  if (!compiled.fn) {
    return (
      <Figure kind="plot" title={spec.title} caption={spec.caption}>
        <p className="g-muted">Can’t plot “{spec.expr}”: {compiled.error}.</p>
      </Figure>
    );
  }

  const xt = niceTicks(x0, x1, Math.max(3, Math.floor(width / 90)));
  const yt = niceTicks(y0, y1, 5);
  const shown = spec.expr
    .replace(/\b([a-z])\b/g, (name) => (name in values ? formatNum(values[name] as number) : name))
    .replace(/\s*\*\s*/g, "·")
    .replace(/\+\s*-/g, "− ")
    .replace(/-\s*-/g, "+ ");
  const hx = hover === null ? null : hover;
  const hy = hx === null ? null : f(hx);

  function onMove(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const x = x0 + ((px - PAD.left) / (width - PAD.left - PAD.right)) * (x1 - x0);
    setHover(x >= x0 && x <= x1 ? x : null);
  }

  return (
    <Figure kind="plot" title={spec.title} caption={spec.caption}>
      <div className="g-plot__eq" aria-live="polite">
        <span className="g-muted">y =</span> <code>{shown}</code>
      </div>
      <div ref={box} className="g-plot__canvas">
        <svg width={width} height={height} role="img" aria-label={`Graph of y = ${shown}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <clipPath id={clipId}>
              <rect x={PAD.left} y={PAD.top} width={width - PAD.left - PAD.right} height={height - PAD.top - PAD.bottom} />
            </clipPath>
          </defs>
          {xt.map((t) => (
            <g key={`x${t}`}>
              <line x1={sx(t)} x2={sx(t)} y1={PAD.top} y2={height - PAD.bottom} className={t === 0 ? "g-axis" : "g-grid"} />
              <text x={sx(t)} y={height - PAD.bottom + 17} textAnchor="middle" className="g-tick">{formatNum(t)}</text>
            </g>
          ))}
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} className={t === 0 ? "g-axis" : "g-grid"} />
              <text x={PAD.left - 8} y={sy(t) + 4} textAnchor="end" className="g-tick">{formatNum(t)}</text>
            </g>
          ))}
          <g clipPath={`url(#${clipId})`}>
            <m.path
              d={path}
              className="g-curve"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={tr({ duration: 0.9, ease: [0.22, 0.61, 0.36, 1] })}
            />
            {hx !== null && hy !== null && Number.isFinite(hy) ? (
              <g className="g-hover">
                <line x1={sx(hx)} x2={sx(hx)} y1={PAD.top} y2={height - PAD.bottom} />
                <circle cx={sx(hx)} cy={sy(hy)} r={5} />
              </g>
            ) : null}
          </g>
        </svg>
        {hx !== null && hy !== null && Number.isFinite(hy) ? (
          <div className="g-tip" style={{ left: Math.min(sx(hx), width - 90), top: Math.max(4, Math.min(sy(hy) - 40, height - 60)) }}>
            x = {formatNum(hx)}
            <br />
            y = {formatNum(hy)}
          </div>
        ) : null}
      </div>
      {spec.params.length > 0 ? (
        <div className="g-plot__params">
          {spec.params.map((p) => (
            <Slider
              key={p.name}
              label={
                p.label && new RegExp(`\\b${p.name}\\b`).test(p.label) ? (
                  p.label
                ) : (
                  <>
                    {p.label ?? "Parameter"} <code>{p.name}</code>
                  </>
                )
              }
              min={p.min}
              max={p.max}
              step={p.step ?? (p.max - p.min) / 100}
              value={values[p.name] as number}
              onChange={(v) => setValues((prev) => ({ ...prev, [p.name]: v }))}
            />
          ))}
        </div>
      ) : null}
    </Figure>
  );
}
