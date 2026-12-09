import { describe, expect, it } from 'vitest';
import { binarySearchFrames, inRange } from './binary-search';
import { compileExpr } from './expr';
import { parseUiSpec } from './schema';

function reference(array: number[], target: number): number {
  return array.indexOf(target);
}

describe('binarySearchFrames', () => {
  const arrays = [[7], [3, 9], [1, 4, 9, 16, 25], [2, 5, 8, 12, 16, 23, 38, 56, 72, 91], Array.from({ length: 15 }, (_, i) => i * 3)];

  it('agrees with a linear search for every position, below, above and between', () => {
    for (const array of arrays) {
      const targets = [...array, (array[0] as number) - 1, (array.at(-1) as number) + 1, (array[0] as number) + 0.5];
      for (const target of targets) {
        const frames = binarySearchFrames(array, target);
        const last = frames.at(-1)!;
        const expected = reference(array, target);
        if (expected >= 0) {
          expect(last.status).toBe('found');
          expect(array[last.mid!]).toBe(target);
        } else {
          expect(last.status).toBe('not-found');
          expect(last.low).toBeGreaterThan(last.high);
        }
        expect(frames.length - 2).toBeLessThanOrEqual(Math.ceil(Math.log2(array.length + 1)));
      }
    }
  });

  it('keeps every compared mid inside the live range and narrows it each step', () => {
    const array = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91];
    const frames = binarySearchFrames(array, 72);
    for (const frame of frames.filter((f) => f.mid !== null)) {
      expect(frame.mid!).toBeGreaterThanOrEqual(frame.low);
      expect(frame.mid!).toBeLessThanOrEqual(frame.high);
      expect(inRange(frame, frame.mid!)).toBe(true);
    }
    const widths = frames.filter((f) => f.status === 'compare').map((f) => f.high - f.low);
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
  });

  it('starts with the whole array and explains the found index', () => {
    const frames = binarySearchFrames([1, 2, 3], 3);
    expect(frames[0]).toMatchObject({ low: 0, high: 2, mid: null, status: 'start' });
    expect(frames.at(-1)!.message).toContain('found at index 2');
  });
});

describe('compileExpr', () => {
  const at = (src: string, vars: Record<string, number>, allowed: string[] = []) => compileExpr(src, allowed)(vars);

  it('handles precedence, unary minus, powers and implicit multiplication', () => {
    expect(at('m*x+b', { x: 2, m: 3, b: 1 }, ['m', 'b'])).toBe(7);
    expect(at('2x^2 - 3x + 1', { x: 2 })).toBe(3);
    expect(at('-x^2', { x: 3 })).toBe(-9);
    expect(at('3(x+1)', { x: 1 })).toBe(6);
    expect(at('mx', { x: 2, m: 4 }, ['m'])).toBe(8);
    expect(at('2^3^2', { x: 0 })).toBe(512);
  });

  it('knows its functions and constants', () => {
    expect(at('sin(pi/2)', { x: 0 })).toBeCloseTo(1);
    expect(at('sqrt(x) + abs(-2) + ln(e)', { x: 9 })).toBeCloseTo(6);
    expect(at('a sin(x)', { x: Math.PI / 2, a: 2 }, ['a'])).toBeCloseTo(2);
  });

  it('rejects anything outside the whitelist', () => {
    expect(() => compileExpr('alert(1)', [])).toThrow();
    expect(() => compileExpr('x; 1', [])).toThrow();
    expect(() => compileExpr('constructor', [])).toThrow();
    expect(() => compileExpr('k*x', [])).toThrow(/unknown name/);
    expect(() => compileExpr('(x+1', [])).toThrow();
  });
});

describe('parseUiSpec', () => {
  it('accepts a valid spec and fills defaults', () => {
    const parsed = parseUiSpec('{"type":"plot","expr":"x^2"}');
    expect(parsed.ok && parsed.spec.type === 'plot' && parsed.spec.x).toEqual([-10, 10]);
  });

  it('rejects bad JSON, unknown types and broken shapes with a readable reason', () => {
    expect(parseUiSpec('{nope')).toEqual({ ok: false, error: 'The visual description is not valid JSON.' });
    expect(parseUiSpec('{"type":"html","html":"<script>"}')).toMatchObject({ ok: false, error: expect.stringContaining('Unknown') });
    expect(parseUiSpec('{"type":"binary-search","array":[3,1,2],"target":2}')).toMatchObject({ ok: false, error: expect.stringContaining('sorted') });
    expect(parseUiSpec('{"type":"quiz","question":"q","options":["a","b"],"answer":5,"explanation":"x"}')).toMatchObject({ ok: false });
    expect(parseUiSpec('{"type":"flow","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"z"}]}')).toMatchObject({ ok: false });
  });
});

import { layerNodes } from '@/components/genui/Flow';

describe('layerNodes', () => {
  const nodes = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
  it('places each node below all its predecessors and survives cycles', () => {
    const layers = layerNodes({
      nodes: nodes('a', 'b', 'c', 'd', 'e', 'f', 'g'),
      edges: [
        { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }, { from: 'd', to: 'f' },
        { from: 'f', to: 'g' }, { from: 'f', to: 'e' }, { from: 'e', to: 'g' }, { from: 'g', to: 'd' }
      ]
    });
    expect(layers).toEqual([['a'], ['b'], ['c'], ['d'], ['f'], ['e'], ['g']]);
  });
  it('keeps disconnected nodes and pure cycles', () => {
    expect(layerNodes({ nodes: nodes('x', 'y'), edges: [{ from: 'x', to: 'y' }, { from: 'y', to: 'x' }] })).toEqual([['x'], ['y']]);
    expect(layerNodes({ nodes: nodes('p', 'q'), edges: [] })).toEqual([['p', 'q']]);
  });
});

describe('fixtures', () => {
  it('every gallery fixture except the deliberately invalid one validates', async () => {
    const { GENUI_FIXTURES } = await import('@/components/genui/fixtures');
    for (const fixture of GENUI_FIXTURES) {
      const parsed = parseUiSpec(JSON.stringify(fixture.spec));
      expect(parsed.ok, fixture.name).toBe(!fixture.name.startsWith('invalid'));
    }
  });
});

describe('LaTeX written the way models write it', () => {
  // Raw text as a model emits it: single backslashes inside JSON strings.
  const raw = String.raw`{"type":"steps","steps":[
    {"title":"Use \(\frac{a}{b}\) and \(\sqrt{x}\)","body":"Since \(\beta \neq \theta\)\nthe next line is prose.","math":"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \times \nabla \rightarrow"},
    {"title":"Second","math":"\(\lim_{h \to 0} \cdot \pi\)"}]}`;

  it('parses single-backslash LaTeX and restores escapes JSON had eaten', () => {
    const parsed = parseUiSpec(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.spec.type !== 'steps') return;
    const [first, second] = parsed.spec.steps;
    expect(first!.title).toBe(String.raw`Use \(\frac{a}{b}\) and \(\sqrt{x}\)`);
    expect(first!.math).toBe(String.raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \times \nabla \rightarrow`);
    // \beta, \neq and \theta inside inline maths come back; the real newline before "the" in prose stays a newline.
    expect(first!.body).toBe('Since ' + String.raw`\(\beta \neq \theta\)` + '\nthe next line is prose.');
    expect(second!.math).toBe(String.raw`\(\lim_{h \to 0} \cdot \pi\)`);
  });

  it('leaves correctly doubled backslashes and code untouched', () => {
    const doubled = parseUiSpec(JSON.stringify({ type: 'steps', steps: [{ title: 'a', math: '\\frac{1}{2}' }, { title: 'b' }] }));
    expect(doubled.ok && doubled.spec.type === 'steps' && doubled.spec.steps[0]!.math).toBe('\\frac{1}{2}');
    const code = parseUiSpec('{"type":"code-trace","code":"def f():\\n\\treturn 1","steps":[{"line":2,"note":"returns"}]}');
    expect(code.ok && code.spec.type === 'code-trace' && code.spec.code).toBe('def f():\n\treturn 1');
  });
});
