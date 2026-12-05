"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { optimisticLinkClick } from "@/lib/client/optimistic-nav";
import { sourceDisplay } from "@/lib/client/source-display";

// Mirrors HIGHLIGHT_START / HIGHLIGHT_END in src/lib/server/search.ts.
const MARK_START = "\u0002";
const MARK_END = "\u0003";
const DEBOUNCE_MS = 220;

interface SearchResults {
  query: string;
  notebooks: Array<{ notebookId: number; title: string }>;
  sources: Array<{
    notebookId: number;
    notebookTitle: string;
    sourceId: number;
    sourceTitle: string;
    sourceKind: string;
    sourceUrl: string | null;
    page: number | null;
    snippet: string;
  }>;
  cards: Array<{ notebookId: number; notebookTitle: string; cardId: number; front: string; back: string }>;
}

/** Renders a server snippet, turning its match markers into <mark> (no HTML is parsed). */
function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest.length > 0) {
    const start = rest.indexOf(MARK_START);
    if (start === -1) {
      parts.push(rest);
      break;
    }
    if (start > 0) parts.push(rest.slice(0, start));
    const end = rest.indexOf(MARK_END, start + 1);
    const matched = rest.slice(start + 1, end === -1 ? undefined : end);
    parts.push(<mark key={key++}>{matched}</mark>);
    rest = end === -1 ? "" : rest.slice(end + 1);
  }
  return <>{parts}</>;
}

/** Highlights each query term inside plain text (used for card matches). */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "giu");
  return (
    <>
      {text.split(re).map((part, index) => (index % 2 === 1 ? <mark key={index}>{part}</mark> : part))}
    </>
  );
}

function termsOf(query: string): string[] {
  return query
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((term) => term.length > 1);
}

/**
 * Search box for the Library tab. While a query is typed it replaces the
 * notebook list (rendered by the page as `children`) with matches from every
 * notebook: notebook titles, source passages and flashcards.
 */
export function LibrarySearch({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (trimmed.length < 2) {
      setResults(null);
      setLoading(false);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`search failed: ${res.status}`);
          setResults((await res.json()) as SearchResults);
          setFailed(false);
        })
        .catch((error: unknown) => {
          if ((error as Error).name !== "AbortError") setFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  // "/" focuses search on desktop, like most web apps.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const terms = termsOf(trimmed);
  const total = results ? results.notebooks.length + results.sources.length + results.cards.length : 0;
  const searching = trimmed.length >= 2;

  return (
    <>
      <div className="search-box" role="search">
        <Icon name="search" size={18} />
        <input
          ref={inputRef}
          className="search-box__input"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Search notes, sources and cards"
          aria-label="Search all notebooks"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
          }}
        />
        {loading ? <span className="spinner" aria-hidden="true" /> : null}
        {query ? (
          <button className="search-box__clear" type="button" aria-label="Clear search" onClick={() => setQuery("")}>
            <Icon name="close" size={16} />
          </button>
        ) : null}
      </div>

      {!searching ? (
        children
      ) : (
        <div className="search-results" aria-live="polite" aria-busy={loading}>
          {failed ? (
            <p className="form-error" role="alert">
              Search is unavailable right now. Try again.
            </p>
          ) : results && total === 0 && !loading ? (
            <div className="empty">
              <Icon name="search" size={24} />
              <p className="h3">No matches</p>
              <p className="small">Nothing in your notebooks matches “{trimmed}”.</p>
            </div>
          ) : null}

          {results && results.notebooks.length > 0 ? (
            <section className="stack--8">
              <div className="section-head">
                <h2>Notebooks</h2>
              </div>
              <div className="rows">
                {results.notebooks.map((hit) => (
                  <Link
                    key={hit.notebookId}
                    className="row"
                    href={`/notebooks/${hit.notebookId}`}
                    onClick={optimisticLinkClick(`/notebooks/${hit.notebookId}`)}
                  >
                    <span className="row__tile tone-sage" aria-hidden="true">
                      <Icon name="layers" size={18} />
                    </span>
                    <span className="row__main">
                      <span className="row__title">
                        <Highlight text={hit.title} terms={terms} />
                      </span>
                    </span>
                    <span className="row__trail">
                      <Icon name="chevron" size={18} />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {results && results.sources.length > 0 ? (
            <section className="stack--8">
              <div className="section-head">
                <h2>In your sources</h2>
              </div>
              <div className="search-hits">
                {results.sources.map((hit, index) => {
                  const display = sourceDisplay({ kind: hit.sourceKind as never, title: hit.sourceTitle, url: hit.sourceUrl });
                  const href = `/notebooks/${hit.notebookId}?source=${hit.sourceId}`;
                  return (
                    <Link key={`${hit.sourceId}-${index}`} className="search-hit" href={href} onClick={optimisticLinkClick(href)}>
                      <span className="search-hit__meta">
                        <span className={`search-hit__dot ${display.tone}`}>
                          <Icon name={display.glyph} size={12} />
                        </span>
                        <span className="search-hit__source">{hit.sourceTitle}</span>
                        {hit.page != null ? <span>· p. {hit.page}</span> : null}
                        <span className="search-hit__notebook">· {hit.notebookTitle}</span>
                      </span>
                      <span className="search-hit__snippet">
                        <Snippet text={hit.snippet} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          {results && results.cards.length > 0 ? (
            <section className="stack--8">
              <div className="section-head">
                <h2>Flashcards</h2>
              </div>
              <div className="search-hits">
                {results.cards.map((hit) => {
                  const href = `/notebooks/${hit.notebookId}?tab=cards`;
                  return (
                    <Link key={hit.cardId} className="search-hit" href={href} onClick={optimisticLinkClick(href)}>
                      <span className="search-hit__meta">
                        <span className="search-hit__dot tone-butter">
                          <Icon name="review" size={12} />
                        </span>
                        <span className="search-hit__source">{hit.notebookTitle}</span>
                      </span>
                      <span className="search-hit__front">
                        <Highlight text={hit.front} terms={terms} />
                      </span>
                      <span className="search-hit__snippet">
                        <Highlight text={hit.back} terms={terms} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
