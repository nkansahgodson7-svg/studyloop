import { z } from 'zod';

/**
 * Generative UI specs. The model picks WHAT to show by writing one fenced
 * ```ui block of JSON; the client registry decides HOW it looks. Everything
 * is validated here before rendering, and nothing the model writes is executed.
 * No React in this file: the chat route imports it for the prompt.
 */

const text = (max = 400) => z.string().trim().min(1).max(max);
const head = {
  title: text(80).optional(),
  caption: text(240).optional()
};

const binarySearch = z
  .object({
    type: z.literal('binary-search'),
    ...head,
    array: z.array(z.number().finite().min(-9999).max(9999)).min(1).max(15),
    target: z.number().finite()
  })
  .refine((s) => s.array.every((v, i) => i === 0 || (s.array[i - 1] as number) <= v), {
    message: 'array must be sorted ascending'
  });

const steps = z.object({
  type: z.literal('steps'),
  ...head,
  steps: z
    .array(z.object({ title: text(100), body: text(500).optional(), math: text(200).optional() }))
    .min(2)
    .max(10)
});

const quiz = z
  .object({
    type: z.literal('quiz'),
    ...head,
    question: text(300),
    options: z.array(text(160)).min(2).max(5),
    answer: z.number().int().min(0),
    explanation: text(500)
  })
  .refine((s) => s.answer < s.options.length, { message: 'answer must index an option' });

const compare = z
  .object({
    type: z.literal('compare'),
    ...head,
    // The first column labels the rows, so its header may be blank.
    columns: z.array(z.string().trim().max(40)).min(2).max(5),
    rows: z.array(z.array(text(200))).min(1).max(10)
  })
  .refine((s) => s.columns.slice(1).every((c) => c.length > 0), { message: 'columns after the first need a header' })
  .refine((s) => s.rows.every((row) => row.length === s.columns.length), {
    message: 'every row needs one cell per column'
  });

const param = z.object({
  name: z.string().regex(/^[a-z]$/, 'single lowercase letter'),
  label: text(40).optional(),
  min: z.number().finite(),
  max: z.number().finite(),
  step: z.number().positive().optional(),
  value: z.number().finite()
});

const plot = z
  .object({
    type: z.literal('plot'),
    ...head,
    expr: z.string().trim().min(1).max(120),
    params: z.array(param).max(3).default([]),
    x: z.tuple([z.number().finite(), z.number().finite()]).default([-10, 10]),
    y: z.tuple([z.number().finite(), z.number().finite()]).optional()
  })
  .refine((s) => s.x[0] < s.x[1] && (!s.y || s.y[0] < s.y[1]), { message: 'ranges must be [min, max]' })
  .refine((s) => s.params.every((p) => p.min < p.max && p.value >= p.min && p.value <= p.max && p.name !== 'x' && p.name !== 'e'), {
    message: 'each param needs min < value < max and a name other than x or e'
  });

const chart = z
  .object({
    type: z.literal('chart'),
    ...head,
    kind: z.enum(['bar', 'line']),
    labels: z.array(text(24)).min(2).max(24),
    series: z.array(z.object({ name: text(30), values: z.array(z.number().finite()) })).min(1).max(3),
    unit: z.string().trim().max(12).optional()
  })
  .refine((s) => s.series.every((x) => x.values.length === s.labels.length), {
    message: 'each series needs one value per label'
  });

const timeline = z.object({
  type: z.literal('timeline'),
  ...head,
  events: z.array(z.object({ when: text(30), title: text(100), body: text(300).optional() })).min(2).max(10)
});

const flow = z
  .object({
    type: z.literal('flow'),
    ...head,
    nodes: z.array(z.object({ id: z.string().trim().min(1).max(24), label: text(60) })).min(2).max(12),
    edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().trim().max(24).optional() })).max(20)
  })
  .refine(
    (s) => {
      const ids = new Set(s.nodes.map((n) => n.id));
      return ids.size === s.nodes.length && s.edges.every((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
    },
    { message: 'node ids must be unique and edges must join two different known nodes' }
  );

const tabs = z.object({
  type: z.literal('tabs'),
  ...head,
  tabs: z.array(z.object({ label: text(30), body: text(800) })).min(2).max(5)
});

const accordion = z.object({
  type: z.literal('accordion'),
  ...head,
  items: z.array(z.object({ title: text(120), body: text(800) })).min(1).max(8)
});

const codeTrace = z
  .object({
    type: z.literal('code-trace'),
    ...head,
    language: z.string().trim().max(20).default('code'),
    code: z.string().min(1).max(1500),
    steps: z
      .array(
        z.object({
          line: z.number().int().min(1),
          note: text(300),
          vars: z.record(z.string().max(20), z.union([z.string().max(40), z.number(), z.boolean()])).optional()
        })
      )
      .min(1)
      .max(30)
  })
  .refine((s) => s.code.split('\n').length <= 40, { message: 'at most 40 lines of code' })
  .refine((s) => s.steps.every((st) => st.line <= s.code.split('\n').length), { message: 'step line out of range' });

export const UiSpecSchema = z.union([
  binarySearch,
  steps,
  quiz,
  compare,
  plot,
  chart,
  timeline,
  flow,
  tabs,
  accordion,
  codeTrace
]);

export type UiSpec = z.infer<typeof UiSpecSchema>;
export type SpecOf<T extends UiSpec['type']> = Extract<UiSpec, { type: T }>;

export type ParsedSpec = { ok: true; spec: UiSpec } | { ok: false; error: string };

/** Parses the JSON inside a ```ui fence. Errors are short and safe to show. */
export function parseUiSpec(source: string): ParsedSpec {
  let json: unknown;
  try {
    json = restoreLatex(JSON.parse(escapeLooseBackslashes(source)));
  } catch {
    return { ok: false, error: 'The visual description is not valid JSON.' };
  }
  const type = (json as { type?: unknown } | null)?.type;
  if (typeof type !== 'string' || !UI_TYPES.includes(type as UiSpec['type'])) {
    return { ok: false, error: `Unknown visual type${typeof type === 'string' ? ` "${type.slice(0, 30)}"` : ''}.` };
  }
  const result = UiSpecSchema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues.find((i) => i.code !== 'invalid_union') ?? result.error.issues[0];
    return { ok: false, error: `Invalid ${type} visual: ${issue?.message ?? 'bad shape'}.` };
  }
  return { ok: true, spec: result.data };
}

/**
 * Models write LaTeX in JSON strings with single backslashes. "\\sqrt" or "\\(" are
 * invalid JSON escapes, so double any backslash that does not start a valid one.
 */
export function escapeLooseBackslashes(source: string): string {
  return source.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (match, next: string) =>
    next.length === 5 || '"\\/bfnrtu'.includes(next) ? match : `\\\\${next}`
  );
}

const CONTROL_TO_LETTER: Record<string, string> = { '\b': 'b', '\f': 'f', '\t': 't', '\r': 'r', '\n': 'n' };

function fixMath(tex: string, withNewlines: boolean): string {
  const controls = withNewlines ? /[\b\f\t\r\n](?=[a-zA-Z])/g : /[\b\f\t\r](?=[a-zA-Z])/g;
  return tex.replace(controls, (c) => `\\${CONTROL_TO_LETTER[c]}`);
}

/**
 * The other half: "\\frac", "\\times", "\\beta", "\\rightarrow" ARE valid JSON escapes
 * (form feed, tab, backspace, CR + letters), so they parse into control characters.
 * Turn those back into LaTeX. Newline + letters (\\neq, \\nabla) is only restored
 * inside maths, because prose legitimately contains line breaks.
 */
export function restoreLatex(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (key === 'code') return value; // real tabs and newlines in source code stay as they are
    if (key === 'math') return fixMath(value, true);
    const outside = fixMath(value, false);
    return outside.replace(/\\\((.*?)\\\)|\\\[(.*?)\\\]/gs, (m) => fixMath(m, true));
  }
  if (Array.isArray(value)) return value.map((v) => restoreLatex(v, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreLatex(v, k)]));
  }
  return value;
}

export const UI_TYPES: UiSpec['type'][] = [
  'binary-search',
  'steps',
  'quiz',
  'compare',
  'plot',
  'chart',
  'timeline',
  'flow',
  'tabs',
  'accordion',
  'code-trace'
];

/** Kept short on purpose: the whole system prompt shares a small tokens-per-minute budget. */
export const GENUI_PROMPT = [
  'Interactive visuals: when seeing or doing teaches better than reading, add ONE fenced block with the language `ui` containing a single JSON object, with prose around it. Most answers need none; never for a plain fact or a short reply.',
  'The app draws it; you only supply the data. Never describe its colours, layout or controls in your prose (you cannot see them); say what to look for instead. Text fields accept **bold**, `code` and inline LaTeX; inside JSON strings write every backslash twice, e.g. "\\\\( \\\\frac{a}{b} \\\\)". Every type also takes optional "title" and "caption". Types:',
  '- binary-search: {"array":[sorted numbers, max 15],"target":n}. The app computes every step itself.',
  '- steps: {"steps":[{"title","body"?,"math"? (bare LaTeX, no delimiters)}]} 2-10 steps of a worked solution or process.',
  '- quiz: {"question","options":[2-5],"answer":index,"explanation"} a self-check question.',
  '- compare: {"columns":[...],"rows":[[one cell per column]]}',
  '- plot: {"expr":"m*x+b","params":[{"name":"m","label":"slope","min":-3,"max":3,"step":0.5,"value":1}],"x":[-10,10],"y":[-10,10]} a function of x the learner can explore with sliders. expr uses + - * / ^ ( ) and sin cos tan sqrt abs log ln exp, pi; params are single letters.',
  '- chart: {"kind":"bar"|"line","labels":[...],"series":[{"name","values":[one per label]}],"unit"?} real data only.',
  '- timeline: {"events":[{"when","title","body"?}]}',
  '- flow: {"nodes":[{"id","label"}],"edges":[{"from","to","label"?}]} a process, pipeline or cause-and-effect graph.',
  '- tabs: {"tabs":[{"label","body"}]} parallel views of one idea. accordion: {"items":[{"title","body"}]} details to open on demand.',
  '- code-trace: {"language","code","steps":[{"line","note","vars"?:{name:value}}]} step through code line by line.',
  'Example: ```ui\n{"type":"binary-search","title":"Find 23","array":[2,5,8,12,16,23,38,56,72,91],"target":23}\n```'
].join('\n');
