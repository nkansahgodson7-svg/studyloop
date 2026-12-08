// Usage: GROQ_API_KEY=... npx tsx scripts/compare-models.ts [model ...]
import { buildSystemPrompt, groqDeltas, parseControlLine } from '../src/lib/server/chat';

const models = process.argv.slice(2).length ? process.argv.slice(2) : ['openai/gpt-oss-120b', 'qwen/qwen3.6-27b'];
const questions = [
  'Compare TCP and UDP.',
  'Walk me through solving 2x + 6 = 14.',
  'Quiz me on photosynthesis with a self-check question.',
  'What is a closure in JavaScript?',
  'Show me how changing the slope affects y = mx + b.',
  'Visualize how binary search narrows down a sorted list.'
];
const key = process.env.GROQ_API_KEY;
if (!key) throw new Error('Set GROQ_API_KEY');

for (const model of models) {
  process.env.GROQ_MODEL = model;
  console.log(`\n=== ${model}`);
  for (const q of questions) {
    const t0 = Date.now();
    let text = '';
    try {
      for await (const d of groqDeltas(key, buildSystemPrompt([]), [{ role: 'user', content: q }])) text += d;
    } catch (e) {
      console.log(`- ${q}\n  ERROR ${(e as Error).message}`);
      continue;
    }
    const first = text.split('\n')[0] ?? '';
    const block = /```visual\n([\s\S]*?)```/.exec(text)?.[1];
    const kind = block ? [/<svg/i.test(block) && 'svg', /<canvas/i.test(block) && 'canvas', /<script/i.test(block) && 'script'].filter(Boolean).join('+') || 'html' : null;
    console.log(
      `- ${q}\n  ${((Date.now() - t0) / 1000).toFixed(1)}s | control-line-first: ${parseControlLine(first) !== null} | <think>: ${/<think>/i.test(text)} | visual: ${block ? `yes (${kind}, ${block.length} chars)` : 'no'}`
    );
  }
}
