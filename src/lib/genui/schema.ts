import { type } from 'arktype';

/**
 * Generative UI specs. The model picks WHAT to show by writing one fenced
 * ```ui block of JSON; the client registry decides HOW it looks. Everything
 * is validated here before rendering, and nothing the model writes is executed.
 * No React in this file: the chat route imports it for the prompt.
 */

const trimmed = type('string.trim');
// Trimmed, then 1..max characters (string length bounds apply to the output of the trim).
const text = (max = 400) => trimmed.to(`1 <= string <= ${max}`);
const optionalText = (max: number) => trimmed.to(`string <= ${max}`);
// JSON.parse turns 1e999 into Infinity, so finiteness is a real check.
const finite = type('number').narrow((n) => Number.isFinite(n));
const head = {
  'title?': text(80),
  'caption?': text(240)
} as const;

const fail = (ctx: { reject: (input: { message: string }) => false }, message: string) =>
  ctx.reject({ message });

const binarySearch = type({
  type: "'binary-search'",
  ...head,
  array: type('-9999 <= number <= 9999').array().atLeastLength(1).atMostLength(15),
  target: finite
}).narrow((s, ctx) =>
  s.array.every((v, i) => i === 0 || (s.array[i - 1] as number) <= v) ||
  fail(ctx, 'array must be sorted ascending')
);

const steps = type({
  type: "'steps'",
  ...head,
  steps: type({ title: text(100), 'body?': text(500), 'math?': text(200) })
    .array()
    .atLeastLength(2)
    .atMostLength(10)
});

const quiz = type({
  type: "'quiz'",
  ...head,
  question: text(300),
  options: text(160).array().atLeastLength(2).atMostLength(5),
  answer: 'number.integer >= 0',
  explanation: text(500)
}).narrow((s, ctx) => s.answer < s.options.length || fail(ctx, 'answer must index an option'));

const compare = type({
  type: "'compare'",
  ...head,
  // The first column labels the rows, so its header may be blank.
  columns: optionalText(40).array().atLeastLength(2).atMostLength(5),
  rows: text(200).array().array().atLeastLength(1).atMostLength(10)
})
  .narrow((s, ctx) =>
    s.columns.slice(1).every((c) => c.length > 0) || fail(ctx, 'columns after the first need a header')
  )
  .narrow((s, ctx) =>
    s.rows.every((row) => row.length === s.columns.length) || fail(ctx, 'every row needs one cell per column')
  );

const param = type({
  name: type(/^[a-z]$/).configure({ message: 'single lowercase letter' }),
  'label?': text(40),
  min: finite,
  max: finite,
  'step?': 'number > 0',
  value: finite
});

const range = type([finite, finite]);

const plot = type({
  type: "'plot'",
  ...head,
  expr: trimmed.to('1 <= string <= 120'),
  params: [param.array().atMostLength(3), '=', () => []],
  x: [range, '=', () => [-10, 10] as [number, number]],
  'y?': range
})
  .narrow((s, ctx) =>
    (s.x[0] < s.x[1] && (!s.y || s.y[0] < s.y[1])) || fail(ctx, 'ranges must be [min, max]')
  )
  .narrow((s, ctx) =>
    s.params.every(
      (p) => p.min < p.max && p.value >= p.min && p.value <= p.max && p.name !== 'x' && p.name !== 'e'
    ) || fail(ctx, 'each param needs min < value < max and a name other than x or e')
  );

const chart = type({
  type: "'chart'",
  ...head,
  kind: "'bar' | 'line'",
  labels: text(24).array().atLeastLength(2).atMostLength(24),
  series: type({ name: text(30), values: finite.array() }).array().atLeastLength(1).atMostLength(3),
  'unit?': optionalText(12)
}).narrow((s, ctx) =>
  s.series.every((x) => x.values.length === s.labels.length) || fail(ctx, 'each series needs one value per label')
);

const timeline = type({
  type: "'timeline'",
  ...head,
  events: type({ when: text(30), title: text(100), 'body?': text(300) }).array().atLeastLength(2).atMostLength(10)
});

const flow = type({
  type: "'flow'",
  ...head,
  nodes: type({ id: trimmed.to('1 <= string <= 24'), label: text(60) }).array().atLeastLength(2).atMostLength(12),
  edges: type({ from: 'string', to: 'string', 'label?': optionalText(24) }).array().atMostLength(20)
}).narrow((s, ctx) => {
  const ids = new Set(s.nodes.map((n) => n.id));
  return (
    (ids.size === s.nodes.length && s.edges.every((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to)) ||
    fail(ctx, 'node ids must be unique and edges must join two different known nodes')
  );
});

const tabs = type({
  type: "'tabs'",
  ...head,
  tabs: type({ label: text(30), body: text(800) }).array().atLeastLength(2).atMostLength(5)
});

const accordion = type({
  type: "'accordion'",
  ...head,
  items: type({ title: text(120), body: text(800) }).array().atLeastLength(1).atMostLength(8)
});

const codeTrace = type({
  type: "'code-trace'",
  ...head,
  language: [optionalText(20), '=', () => 'code'],
  code: '1 <= string <= 1500',
  steps: type({
    line: 'number.integer >= 1',
    note: text(300),
    'vars?': type({ '[string]': type('string <= 40').or('number').or('boolean') })
  })
    .array()
    .atLeastLength(1)
    .atMostLength(30)
})
  .narrow((s, ctx) => s.code.split('\n').length <= 40 || fail(ctx, 'at most 40 lines of code'))
  .narrow(
    (s, ctx) =>
      s.steps.every((st) => st.line <= s.code.split('\n').length) || fail(ctx, 'step line out of range')
  )
  .narrow(
    (s, ctx) =>
      s.steps.every((st) => !st.vars || Object.keys(st.vars).every((k) => k.length <= 20)) ||
      fail(ctx, 'variable names are at most 20 characters')
  );

export const UiSpecSchema = type.or(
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
);

export type UiSpec = typeof UiSpecSchema.infer;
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
  const kind = (json as { type?: unknown } | null)?.type;
  if (typeof kind !== 'string' || !UI_TYPES.includes(kind as UiSpec['type'])) {
    return { ok: false, error: `Unknown visual type${typeof kind === 'string' ? ` "${kind.slice(0, 30)}"` : ''}.` };
  }
  const result = UiSpecSchema(json);
  if (result instanceof type.errors) {
    return { ok: false, error: `Invalid ${kind} visual: ${result[0]?.message ?? 'bad shape'}.` };
  }
  return { ok: true, spec: result };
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
