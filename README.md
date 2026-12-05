# StudyLoop

An AI study workspace that turns your own material into answers, flashcards and quizzes, then brings it back for review on a spaced-repetition schedule. Capture → understand → recall → repeat.

## Features

- **Notebooks** that hold your sources: PDFs, PowerPoint decks (with slide previews), Word documents, web pages, pasted text and YouTube videos.
- **Search** across every notebook's sources, flashcards and titles from the Library (press `/` on desktop).
- **Chat** with a notebook's sources. You can edit, retry and regenerate messages.
- **Flashcards** generated from sources or written by hand, graded with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) and surfaced in a daily review queue. Export any notebook's cards to Anki or CSV.
- **Daily goal and streak** on the Review tab, with the last seven days of activity.
- **Quizzes** generated from sources, with attempts, results, and a way to turn missed questions into cards.
- **Bring your own key**: users can save a personal LLM key (encrypted at rest). Everyone else uses the shared default key.
- **Accounts** with invite-code signup and an admin area for managing users.
- Installable as a PWA, with an opening animation when the app launches.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · SQLite / [Turso](https://turso.tech) via `@libsql/client` · Groq for LLM calls · UploadThing for PowerPoint originals · Vitest + Playwright · oxlint · deployed on Vercel.

## Getting started

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # then fill in the values below
npm run db:migrate
npm run dev
```

Open <http://localhost:3000>. Without `TURSO_DATABASE_URL`, a local SQLite file is used.

To create an admin account, run `npm run seed:admin`.

## Environment variables

See `.env.example` for the full, commented list.

| Variable | Required | Purpose |
|---|---|---|
| `ENCRYPTION_SECRET` | Yes (prod) | Encrypts users' saved LLM keys. Also the fallback for `SESSION_SECRET`. |
| `GROQ_API_KEY` | Yes | Default LLM key for users without their own. |
| `SIGNUP_INVITE_CODE` | For signup | Shared code enabling self-service signup. Unset closes signup. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Prod | Hosted database. Local SQLite if unset. |
| `SESSION_SECRET` | No | Signs the session cookie. Rotating it signs everyone out. |
| `UPLOADTHING_TOKEN` | No | Stores PowerPoint originals for rendered thumbnails. |
| `CRON_SECRET` | With UploadThing | Authorizes the daily cleanup cron on Vercel. |
| `DEMO_PASSWORD` | No | Creates the public demo account. |
| `TRUST_PROXY_HOPS` | No | Proxy count for rate-limit client IP. Leave unset on Vercel. |
| `MIGRATE_ON_PREVIEW` | No | Set to `1` to run migrations on Vercel preview builds (only if previews use their own database). |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Migrate the database (production only on Vercel), then build |
| `npm start` | Serve the production build |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run typecheck` | Type-check with `tsc` |
| `npm run lint` | Lint with oxlint |
| `npm run gate` | Tests, typecheck, lint and build — run before a PR |
| `npm run db:migrate` | Apply database migrations |
| `npm run seed:admin` | Create an admin user |

## Project layout

```
src/app/          Pages and API routes (notebooks, library, review, admin, auth…)
src/components/   Shared UI
src/lib/server/   Server logic: auth, chat, cards, quizzes, FSRS, ingest, migrations
src/lib/pdf, ppt/ Source parsing
e2e/              Playwright tests
frontend/         Original static UI mockup (design reference, not served)
docs/spec.md      Product spec
docs/design.md    Design system
docs/plans/       Feature plans and specs
```

## Deployment

Deployed on Vercel. `vercel.json` schedules a daily cron (`/api/cron/cleanup-source-files`) that removes PowerPoint uploads that never became a source. The build runs migrations automatically via `prebuild`, but only for production builds (and builds outside Vercel). Preview builds skip them so an unmerged branch can't change the production database; set `MIGRATE_ON_PREVIEW=1` if previews have their own database.
