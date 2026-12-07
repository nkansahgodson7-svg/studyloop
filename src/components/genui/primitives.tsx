"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { m, useReducedMotion, type Transition } from "motion/react";
import { Icon } from "@/components/ui/icons";
import { inline } from "@/components/chat/Markdown";
import { loadKatex, renderTex } from "@/lib/client/katex";

/** Shared motion presets: one spring for movement, one ease for fades, so every visual moves the same way. */
export const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 } as const;
export const softSpring = { type: "spring", stiffness: 260, damping: 30 } as const;
export const fade = { duration: 0.22, ease: [0.22, 0.61, 0.36, 1] } as const;

/**
 * Every transition goes through this: with reduced motion requested, things move
 * to their new state instantly (MotionConfig alone only stops transforms, not
 * left/width/height/pathLength).
 */
export function useTr() {
  const reduce = useReducedMotion();
  return useCallback((t: Transition): Transition => (reduce ? { duration: 0 } : t), [reduce]);
}

/** Spec text: inline markdown and KaTeX, paragraphs on blank lines or newlines. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const paragraphs = text.split(/\n+/).filter((p) => p.trim().length > 0);
  return (
    <div className={className ? `g-rich ${className}` : "g-rich"}>
      {paragraphs.map((p, i) => (
        <p key={i}>{inline(p, `rt${i}`)}</p>
      ))}
    </div>
  );
}

export function Figure({
  title,
  caption,
  kind,
  children,
  onKeyDown,
  footer
}: {
  title?: string;
  caption?: string;
  kind: string;
  children: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  footer?: ReactNode;
}) {
  const tr = useTr();
  return (
    <m.figure
      className={`g-figure g-figure--${kind}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={tr(fade)}
      tabIndex={onKeyDown ? 0 : undefined}
      onKeyDown={onKeyDown}
      aria-label={title ?? undefined}
    >
      {title ? (
        <header className="g-figure__head">
          <span className="g-figure__title">{inline(title, "t")}</span>
        </header>
      ) : null}
      <div className="g-figure__body">{children}</div>
      {footer}
      {caption ? <figcaption className="g-figure__caption">{inline(caption, "c")}</figcaption> : null}
    </m.figure>
  );
}

export function Btn({
  children,
  onClick,
  label,
  variant = "ghost",
  disabled,
  pressed
}: {
  children: ReactNode;
  onClick: () => void;
  label?: string;
  variant?: "ghost" | "primary" | "icon";
  disabled?: boolean;
  pressed?: boolean;
}) {
  const tr = useTr();
  return (
    <m.button
      type="button"
      className={`g-btn g-btn--${variant}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.94 }}
      transition={tr(spring)}
    >
      {children}
    </m.button>
  );
}

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const tr = useTr();
  const id = useId();
  return (
    <div className="g-seg" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            className={active ? "g-seg__opt is-active" : "g-seg__opt"}
            onClick={() => onChange(option.value)}
          >
            {active ? <m.span layoutId={`seg-${id}`} className="g-seg__pill" transition={tr(spring)} /> : null}
            <span className="g-seg__text">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange
}: {
  label: ReactNode;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="g-slider">
      <label htmlFor={id} className="g-slider__label">
        <span>{label}</span>
        <output className="g-slider__value">{formatNum(value)}</output>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ "--g-fill": `${pct}%` } as React.CSSProperties}
      />
    </div>
  );
}

export function formatNum(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(Math.abs(n) < 1 ? 3 : 2)));
}

export const SPEEDS = [0.5, 1, 2] as const;

/** Step-through state for any process visual: index, playback and speed, with keyboard shortcuts. */
export function useStepper(count: number) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const last = count - 1;

  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, last)));
  }, [last]);

  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setIndex((i) => Math.min(i + 1, last)), 1500 / speed);
    return () => clearTimeout(timer);
  }, [playing, index, last, speed]);

  const next = useCallback(() => setIndex((i) => Math.min(i + 1, last)), [last]);
  const prev = useCallback(() => {
    setPlaying(false);
    setIndex((i) => Math.max(i - 1, 0));
  }, []);
  const reset = useCallback(() => {
    setPlaying(false);
    setIndex(0);
  }, []);
  const toggle = useCallback(() => {
    if (!playing && index >= last) setIndex(0);
    setPlaying(!playing);
  }, [playing, index, last]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      // Only when the figure itself is focused, so sliders and buttons keep their own keys.
      if (event.target !== event.currentTarget) return;
      if (event.key === "ArrowRight") next();
      else if (event.key === "ArrowLeft") prev();
      else if (event.key === " " || event.key === "k") toggle();
      else if (event.key === "Home") reset();
      else return;
      event.preventDefault();
    },
    [next, prev, toggle, reset]
  );

  return { index, setIndex, count, last, playing, speed, setSpeed, next, prev, reset, toggle, onKeyDown };
}

export type Stepper = ReturnType<typeof useStepper>;

export function StepControls({ stepper, playable = true }: { stepper: Stepper; playable?: boolean }) {
  const tr = useTr();
  const { index, last, playing, speed } = stepper;
  const progress = last === 0 ? 1 : index / last;
  return (
    <div className="g-controls">
      <div className="g-controls__progress" aria-hidden="true">
        <m.span className="g-controls__bar" animate={{ scaleX: progress }} transition={tr(softSpring)} />
      </div>
      <div className="g-controls__row">
        <div className="g-controls__buttons">
          <Btn variant="icon" label="Restart" onClick={stepper.reset} disabled={index === 0 && !playing}>
            <Icon name="reset" size={17} />
          </Btn>
          <Btn variant="icon" label="Previous step" onClick={stepper.prev} disabled={index === 0}>
            <Icon name="prev" size={17} />
          </Btn>
          {playable ? (
            <Btn variant="primary" label={playing ? "Pause" : index >= last ? "Replay" : "Play"} onClick={stepper.toggle}>
              <Icon name={playing ? "pause" : "playSolid"} size={17} />
            </Btn>
          ) : null}
          <Btn variant="icon" label="Next step" onClick={stepper.next} disabled={index >= last}>
            <Icon name="next" size={17} />
          </Btn>
        </div>
        <span className="g-controls__count" aria-live="polite">
          Step {index + 1} <span className="g-muted">of {last + 1}</span>
        </span>
        {playable ? (
          <div className="g-controls__speed">
            <Segmented
              label="Playback speed"
              options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
              value={speed}
              onChange={stepper.setSpeed}
            />
            {/* Narrow figures: one button that cycles the speed, so the controls stay on one row. */}
            <Btn
              variant="ghost"
              label={`Playback speed ${speed}×, tap to change`}
              onClick={() => stepper.setSpeed(SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] as number)}
            >
              {speed}×
            </Btn>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Display maths through the app's on-demand KaTeX (escapes input, trust: false). */
export function TeX({ tex }: { tex: string }) {
  const [, setReady] = useState(false);
  // Models often wrap display maths in delimiters KaTeX would choke on inside math mode.
  const bare = tex.trim().replace(/^(\\\(|\\\[|\$\$?)([\s\S]*?)(\\\)|\\\]|\$\$?)$/, "$2").trim();
  const html = renderTex(bare, true);
  useEffect(() => {
    if (html !== null) return;
    let live = true;
    void loadKatex().then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [html]);
  return html === null ? (
    <div className="g-tex">{bare}</div>
  ) : (
    <div className="g-tex" dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/** Measured width of an element, so SVG charts draw at real pixel sizes (readable text on phones). */
export function useWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round, readable axis ticks covering [min, max]. */
/** Round axis ticks for [min, max]. With `cover`, the ticks extend to enclose the data (charts); without, they stay inside a fixed range (plots). */
export function niceTicks(min: number, max: number, target = 5, cover = false): number[] {
  if (min === max) return [min];
  const raw = (max - min) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((f) => f * mag >= raw) ?? 10) * mag;
  const start = (cover ? Math.floor(min / step) : Math.ceil(min / step)) * step;
  const end = cover ? Math.ceil(max / step) * step : max;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const grouped = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
/** Axis labels: 1.2M, 800k. */
export const formatTick = (n: number) => (Math.abs(n) >= 10000 ? compact.format(n) : formatNum(n));
/** Exact values for tooltips: 100,000. */
export const formatValue = (n: number) => (Number.isInteger(n) || Math.abs(n) >= 100 ? grouped.format(n) : formatNum(n));
