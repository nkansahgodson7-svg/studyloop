# Generative UI

The tutor decides **what** to show; this folder decides **how** it looks and behaves.

```
model answer ─▶ ```ui {json}``` ─▶ parseUiSpec (arktype, src/lib/genui/schema.ts)
             ─▶ REGISTRY[type] (GenUiBlock.tsx) ─▶ component built from primitives.tsx
```

Nothing the model writes is executed. Specs are JSON, validated with size limits, and
anything that must be correct is computed here (binary-search frames, plotted points,
flowchart layers), never trusted from the model. Invalid specs render a calm
"couldn't be shown" card with the raw description.

## The visual standard

Every visual must:

- **Sit in a `Figure`.** It is the only frame: title, body, optional controls footer and caption. Never nest frames.
- **Use the tokens.** App colours (`--ink`, `--muted`, `--line`, `--surface`, `--surface-2`, `--brand`, `--brand-soft`, `--accent-soft`, `--sky`, `--butter`, …) plus the `.g-figure` scale: `--g-radius` 16, `--g-radius-sm` 10, inner cards 12; `--g-text` 14.5 / `--g-small` 12.5; titles 15px/620. No new hex colours without a reason in a comment.
- **Use the primitives.** `Btn`, `Segmented`, `Slider`, `StepControls` + `useStepper` (prev / play-pause / next / reset / speed, ←/→/space/Home on the focused figure), `RichText` (markdown + inline KaTeX), `TeX` (display maths), `useWidth` (charts draw at real pixel width, never a scaled viewBox), `niceTicks`, `formatTick`/`formatValue`.
- **Move with intent, through `useTr()`.** Shared `spring` for movement, `fade` for content swaps, stagger ≤ 40–80 ms per item. `useTr()` makes every transition instant under `prefers-reduced-motion`; CSS keyframes need their own reduced-motion rule.
- **Fit 390px with no page overflow.** Use container queries (`@container`, the figure is the container). Content that cannot shrink (long arrays, code) scrolls inside its own strip; tables become labelled cards.
- **Be operable.** Touch targets ≥ 42px on coarse pointers, visible `:focus-visible` ring, real buttons with labels, `aria-live` on the explanation that changes with each step.
- **Keep labels from colliding by construction.** Give each label its own lane (binary-search pointers), thin axis labels by measured width, and place edge labels beside edges.

Two traps inside chat:

- **Chat Markdown styles leak in.** `.md ol/li/p` reach into figures. Component list and paragraph rules need `:is(.md, body) .g-figure …` specificity.
- **Every `<svg>` is styled as a 24px icon app-wide.** Drawing surfaces opt out (see the reset at the top of the plot/chart section in `genui.css`).

## Adding a component

1. **Schema:** add an arktype schema with limits to `src/lib/genui/schema.ts`, add it to the union and `UI_TYPES`, and add **one** prompt line to `GENUI_PROMPT`. The prompt shares a small tokens-per-minute budget.
2. **Component:** write `X.tsx` on the primitives and register it in `GenUiBlock.tsx`.
3. **Fixture:** add one to `fixtures.ts`, plus edge cases. They render at `/dev/genui` (dev only, 404 in production) and are validated by the tests.
4. **Tests:** cover any logic (engines, layouts, parsers) in `src/lib/genui/genui.test.ts`.
5. **Check it in the browser:** screenshot it at 1280 and 390, use it with pointer and keyboard, and turn on reduced motion. Then run `scripts/compare-models.ts` to check that real model output validates.
