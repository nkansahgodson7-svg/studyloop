import { getJson } from "./api";

export interface NotebookSource {
  id: number;
  kind: "pdf" | "ppt" | "youtube" | "text";
  title: string;
  url: string | null;
  meta: string;
  pageCount?: number | null;
  createdAt: string;
}

export interface NotebookCard {
  id: number;
  sourceId?: number | null;
  front: string;
  back: string;
  createdAt: string;
  generatedAt?: string | null;
  batchId?: number | null;
  batchCreatedAt?: string | null;
  batchSourceSummary?: string | null;
  due: string;
  state: number;
  stability?: number;
}

export interface NotebookBatch {
  id: number;
  createdAt: string;
  sourceSummary: string;
  focus: string | null;
  cardCount: number;
}

export interface NotebookLastQuiz {
  examId: number;
  title: string;
  score: number;
  at: string;
}

export interface NotebookBundle {
  id: number;
  title: string;
  sources: NotebookSource[];
  cards: NotebookCard[];
  batches: NotebookBatch[];
  lastQuiz?: NotebookLastQuiz | null;
}

const BUNDLE_TTL_MS = 30_000;

const bundleCache = new Map<number, { value: NotebookBundle; at: number }>();
const inflightBundles = new Map<number, Promise<NotebookBundle>>();

function normalize(bundle: NotebookBundle): NotebookBundle {
  return {
    ...bundle,
    sources: bundle.sources.map((source) => (source.meta === "{}" ? { ...source, meta: "" } : source))
  };
}

/** The cached bundle if it is still fresh, so a screen can paint it without waiting. */
export function peekNotebook(id: number, { stale = false }: { stale?: boolean } = {}): NotebookBundle | null {
  const entry = bundleCache.get(id);
  return entry && (stale || Date.now() - entry.at < BUNDLE_TTL_MS) ? entry.value : null;
}

export function clearNotebooks(): void {
  bundleCache.clear();
}

/**
 * Loads a notebook bundle, sharing one request across screens. Opening a chat
 * used to refetch the whole bundle the notebook page had just loaded; now it
 * reads the cache, so only the conversation is fetched.
 */
export async function loadNotebook(
  id: number,
  { force = false }: { force?: boolean } = {}
): Promise<NotebookBundle> {
  if (!force) {
    const cached = peekNotebook(id);
    if (cached) return cached;
    const pending = inflightBundles.get(id);
    if (pending) return pending;
  }
  const request = getJson<NotebookBundle>(`/api/notebooks/${id}/bundle`)
    .then((bundle) => {
      const value = normalize(bundle);
      bundleCache.set(id, { value, at: Date.now() });
      return value;
    })
    .finally(() => {
      if (inflightBundles.get(id) === request) inflightBundles.delete(id);
    });
  inflightBundles.set(id, request);
  return request;
}

/** Drop a cached bundle so the next read refetches (e.g. after an exam score changes). */
export function invalidateNotebook(id: number): void {
  bundleCache.delete(id);
}

export function dueCount(cards: NotebookCard[], now = Date.now()): number {
  return cards.filter((card) => new Date(card.due).getTime() <= now).length;
}

/**
 * Starts loading a notebook as soon as it is tapped, in parallel with the route
 * change, instead of after the new screen mounts. Shares the request the page
 * then makes, and never throws: the page reports errors itself.
 */
export function prefetchNotebookForHref(href: string): void {
  const match = /^\/notebooks\/(\d+)(?:[?#]|$)/.exec(href);
  if (!match) return;
  void loadNotebook(Number(match[1])).catch(() => undefined);
}
