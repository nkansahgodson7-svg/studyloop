/**
 * A small whitelist expression compiler for plots: numbers, x, single-letter
 * parameters, + - * / ^, parentheses, implicit multiplication (2x, 3(x+1)) and
 * a fixed set of functions. Never eval: model text only becomes these closures.
 */
type Fn = (vars: Record<string, number>) => number;

const FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  floor: Math.floor
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

type Token = { kind: 'num'; value: number } | { kind: 'id'; value: string } | { kind: 'op'; value: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i] as string;
    if (/\s/.test(ch)) {
      i += 1;
    } else if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) throw new Error(`bad number at ${i}`);
      tokens.push({ kind: 'num', value: Number(m[0]) });
      i += m[0].length;
    } else if (/[a-z]/i.test(ch)) {
      const m = /^[a-z]+/i.exec(src.slice(i)) as RegExpExecArray;
      const word = m[0].toLowerCase();
      // Split runs like "mx" into "m" "x"; keep known function/constant names whole.
      if (word in FUNCS || word in CONSTS) tokens.push({ kind: 'id', value: word });
      else for (const letter of word) tokens.push({ kind: 'id', value: letter });
      i += m[0].length;
    } else if ('+-*/^()'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
    } else {
      throw new Error(`unexpected "${ch}"`);
    }
  }
  return tokens;
}

export function compileExpr(src: string, allowed: string[]): Fn {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.kind === 'op' && peek()?.value === v;
  const startsPrimary = () => {
    const t = peek();
    return !!t && (t.kind === 'num' || t.kind === 'id' || (t.kind === 'op' && t.value === '('));
  };

  function expr(): Fn {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as Token).value;
      const l = left;
      const r = term();
      left = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return left;
  }
  function term(): Fn {
    let left = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = (tokens[pos++] as Token).value;
        const l = left;
        const r = unary();
        left = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
      } else if (startsPrimary()) {
        const l = left;
        const r = power();
        left = (v) => l(v) * r(v);
      } else {
        return left;
      }
    }
  }
  function unary(): Fn {
    if (isOp('-')) {
      pos += 1;
      const inner = unary();
      return (v) => -inner(v);
    }
    if (isOp('+')) {
      pos += 1;
      return unary();
    }
    return power();
  }
  function power(): Fn {
    const base = primary();
    if (isOp('^')) {
      pos += 1;
      const exponent = unary();
      return (v) => Math.pow(base(v), exponent(v));
    }
    return base;
  }
  function primary(): Fn {
    const t = tokens[pos++];
    if (!t) throw new Error('unexpected end');
    if (t.kind === 'num') {
      const n = t.value;
      return () => n;
    }
    if (t.kind === 'op' && t.value === '(') {
      const inner = expr();
      if (!isOp(')')) throw new Error('missing )');
      pos += 1;
      return inner;
    }
    if (t.kind === 'id') {
      const name = t.value;
      if (name in FUNCS) {
        const f = FUNCS[name] as (v: number) => number;
        const arg = isOp('(') ? primary() : power();
        return (v) => f(arg(v));
      }
      if (name in CONSTS) {
        const c = CONSTS[name] as number;
        return () => c;
      }
      if (name === 'x' || allowed.includes(name)) return (v) => v[name] ?? NaN;
      throw new Error(`unknown name "${name}"`);
    }
    throw new Error(`unexpected "${t.value}"`);
  }

  const fn = expr();
  if (pos !== tokens.length) throw new Error(`unexpected "${(tokens[pos] as Token).value}"`);
  return fn;
}
