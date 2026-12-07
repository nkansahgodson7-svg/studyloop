import React from 'react';
import { createLibrary, defineComponent } from '@openuidev/react-lang';
import { z } from 'zod/v4';

// No hooks and no "use client": the server imports this file to build the prompt.
const Stack = defineComponent({
  name: 'Stack',
  description: 'Vertical container. Always the root; holds the other components in order.',
  props: z.object({ children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <div className="oui-stack">{props.children.map((child, i) => <div key={i}>{renderNode(child)}</div>)}</div>
  )
});

const Callout = defineComponent({
  name: 'Callout',
  description: 'Highlighted note: a tip, a warning, or a key takeaway.',
  props: z.object({
    tone: z.enum(['tip', 'warning', 'key']).describe('tip, warning, or key takeaway'),
    text: z.string()
  }),
  component: ({ props }) => <p className={`oui-callout oui-callout--${props.tone}`}>{props.text}</p>
});

const Steps = defineComponent({
  name: 'Steps',
  description: 'Numbered procedure or worked-solution steps.',
  props: z.object({ items: z.array(z.string()) }),
  component: ({ props }) => (
    <ol className="oui-steps">{props.items.map((item, i) => <li key={i}>{item}</li>)}</ol>
  )
});

const Compare = defineComponent({
  name: 'Compare',
  description: 'Table comparing items. Each row has the same number of cells as columns.',
  props: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  component: ({ props }) => (
    <div className="oui-scroll">
      <table className="oui-table">
        <thead><tr>{props.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>
          {props.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  )
});

const Reveal = defineComponent({
  name: 'Reveal',
  description: 'Self-check: a question whose answer is hidden until the learner opens it.',
  props: z.object({ question: z.string(), answer: z.string() }),
  component: ({ props }) => (
    <details className="oui-reveal">
      <summary>{props.question}</summary>
      <p>{props.answer}</p>
    </details>
  )
});

export const openuiLibrary = createLibrary({
  components: [Stack, Callout, Steps, Compare, Reveal],
  root: 'Stack'
});

export const OPENUI_PROMPT = openuiLibrary.prompt({
  preamble: [
    'Optional rich blocks: when a visual element teaches better than prose (a comparison table,',
    'worked steps, a self-check question, a highlighted tip), embed ONE fenced block with the language',
    '`openui` inside your normal markdown answer. Plain answers stay plain markdown; use at most one block.',
    'The block MUST start with a line containing exactly ```openui and end with a line containing exactly ```. Never write OpenUI statements (root = ...) outside that fence.',
    'Inside the block write only the language below. Text outside it is ordinary markdown.'
  ].join(' '),
  examples: [
    '```openui\nroot = Stack([tip, steps])\ntip = Callout("key", "Energy is conserved.")\nsteps = Steps(["Set up the equation", "Solve for x"])\n```'
  ]
});
