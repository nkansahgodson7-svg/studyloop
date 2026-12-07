"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { m } from "motion/react";
import type { SpecOf } from "@/lib/genui/schema";
import { inline } from "@/components/chat/Markdown";
import { Figure, fade, useTr } from "./primitives";

type Spec = SpecOf<"flow">;

/**
 * Layers nodes top to bottom. Edges that close a cycle (found by depth-first
 * search from the sources, in spec order) are set aside so the rest is a DAG,
 * then each node sits one layer below its deepest predecessor. Back edges are
 * still drawn, as loops at the side.
 */
export function layerNodes(spec: Pick<Spec, "nodes" | "edges">): string[][] {
  const ids = spec.nodes.map((n) => n.id);
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  const hasIncoming = new Set<string>();
  for (const e of spec.edges) {
    out.get(e.from)?.push(e.to);
    hasIncoming.add(e.to);
  }
  const back = new Set<string>();
  const state = new Map<string, 1 | 2>(); // 1 = on the DFS stack, 2 = done
  const visit = (id: string) => {
    state.set(id, 1);
    for (const to of out.get(id) ?? []) {
      if (state.get(to) === 1) back.add(`${id}>${to}`);
      else if (!state.has(to)) visit(to);
    }
    state.set(id, 2);
  };
  for (const id of ids.filter((x) => !hasIncoming.has(x))) if (!state.has(id)) visit(id);
  for (const id of ids) if (!state.has(id)) visit(id);

  const level = new Map<string, number>();
  const depth = (id: string, seen: Set<string>): number => {
    const known = level.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const preds = spec.edges.filter((e) => e.to === id && !back.has(`${e.from}>${e.to}`));
    const value = preds.length === 0 ? 0 : Math.max(...preds.map((e) => depth(e.from, seen) + 1));
    level.set(id, value);
    return value;
  };
  const layers: string[][] = [];
  for (const id of ids) (layers[depth(id, new Set())] ??= []).push(id);
  return layers.filter(Boolean);
}

type Edge = { key: string; d: string; lx: number; ly: number; side: boolean; label?: string; from: string; to: string };

export default function Flow({ spec }: { spec: Spec }) {
  const tr = useTr();
  const layers = useMemo(() => layerNodes(spec), [spec]);
  const labels = useMemo(() => new Map(spec.nodes.map((n) => [n.id, n.label])), [spec.nodes]);
  const levelOf = useMemo(() => new Map(layers.flatMap((layer, i) => layer.map((id) => [id, i] as const))), [layers]);
  const box = useRef<HTMLDivElement>(null);
  const nodeEls = useRef(new Map<string, HTMLButtonElement>());
  const [edges, setEdges] = useState<Edge[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [selected, setSelected] = useState<string | null>(null);

  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const measure = () => {
      const base = root.getBoundingClientRect();
      const rect = (id: string) => {
        const r = nodeEls.current.get(id)?.getBoundingClientRect();
        return r ? { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height } : null;
      };
      const next: Edge[] = [];
      spec.edges.forEach((e, i) => {
        const a = rect(e.from);
        const b = rect(e.to);
        if (!a || !b) return;
        let d: string;
        let lx: number;
        let ly: number;
        let side = false;
        const skip = (levelOf.get(e.to) ?? 0) - (levelOf.get(e.from) ?? 0) > 1;
        if (skip) {
          // Jumps over a layer: route around the left so it never runs behind a node in between.
          const x1 = a.x;
          const y1 = a.y + a.h / 2;
          const x2 = b.x - 3;
          const y2 = b.y + b.h / 2;
          const outX = Math.max(4, Math.min(x1, x2) - 30);
          d = `M${x1},${y1} C${outX},${y1} ${outX},${y2} ${x2},${y2}`;
          lx = outX + 8;
          ly = (y1 + y2) / 2;
        } else if (b.y > a.y + a.h / 2) {
          const x1 = a.x + a.w / 2;
          const y1 = a.y + a.h;
          const x2 = b.x + b.w / 2;
          const y2 = b.y - 3;
          const my = (y1 + y2) / 2;
          d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
          lx = (x1 + x2) / 2 + 8;
          ly = my;
          side = true;
        } else {
          // Back or sideways edge: loop out to the right of both nodes.
          const x1 = a.x + a.w;
          const y1 = a.y + a.h / 2;
          const x2 = b.x + b.w + 3;
          const y2 = b.y + b.h / 2;
          const out = Math.max(x1, x2) + 28;
          d = `M${x1},${y1} C${out},${y1} ${out},${y2} ${x2},${y2}`;
          lx = out - 6;
          ly = (y1 + y2) / 2;
        }
        next.push({ key: `${e.from}-${e.to}-${i}`, d, lx, ly, side, label: e.label, from: e.from, to: e.to });
      });
      setEdges(next);
      setSize({ w: base.width, h: base.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [spec.edges, layers, levelOf]);

  const near = (id: string) => selected === null || id === selected || spec.edges.some((e) => (e.from === selected && e.to === id) || (e.to === selected && e.from === id));

  return (
    <Figure kind="flow" title={spec.title} caption={spec.caption}>
      <div ref={box} className="g-flow">
        <svg className="g-flow__edges" width={size.w} height={size.h} aria-hidden="true">
          <defs>
            <marker id="g-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--line-strong)" />
            </marker>
            <marker id="g-arrow-lit" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--brand)" />
            </marker>
          </defs>
          {edges.map((edge, i) => {
            const lit = selected !== null && (edge.from === selected || edge.to === selected);
            return (
              <m.path
                key={edge.key}
                d={edge.d}
                className={lit ? "g-flow__edge is-lit" : selected ? "g-flow__edge is-dim" : "g-flow__edge"}
                markerEnd={lit ? "url(#g-arrow-lit)" : "url(#g-arrow)"}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: selected !== null && !lit ? 0.3 : 1 }}
                transition={tr({ duration: 0.5, delay: 0.25 + i * 0.06, ease: [0.22, 0.61, 0.36, 1] })}
              />
            );
          })}
        </svg>
        {edges.map((edge) =>
          edge.label ? (
            <span key={`l-${edge.key}`} className={edge.side ? "g-flow__label is-side" : "g-flow__label"} style={{ left: edge.lx, top: edge.ly }}>
              {edge.label}
            </span>
          ) : null
        )}
        {layers.map((layer, li) => (
          <div key={li} className="g-flow__layer">
            {layer.map((id) => (
              <m.button
                key={id}
                ref={(el: HTMLButtonElement | null) => {
                  if (el) nodeEls.current.set(id, el);
                  else nodeEls.current.delete(id);
                }}
                type="button"
                className={selected === id ? "g-flow__node is-selected" : near(id) ? "g-flow__node" : "g-flow__node is-dim"}
                aria-pressed={selected === id}
                onClick={() => setSelected(selected === id ? null : id)}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: near(id) ? 1 : 0.4, y: 0 }}
                transition={tr({ ...fade, delay: selected === null ? li * 0.08 : 0 })}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
              >
                {inline(labels.get(id) ?? id, id)}
              </m.button>
            ))}
          </div>
        ))}
      </div>
      <p className="g-flow__hint g-muted">{selected ? "Showing what connects to it. Tap again to clear." : "Tap a step to trace its connections."}</p>
    </Figure>
  );
}

