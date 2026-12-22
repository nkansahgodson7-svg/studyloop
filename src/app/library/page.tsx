"use client";

import Link from "next/link";
import { EarlyFetch } from "@/components/EarlyFetch";
import { LibrarySearch } from "@/components/library/LibrarySearch";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { RowSkeletonList, Skeleton } from "@/components/ui/Skeleton";
import { SkeletonSwap } from "@/components/ui/SkeletonSwap";
import { Icon, TONES, plural } from "@/components/ui/icons";
import { useNotebookList } from "@/lib/client/useNotebooks";
import { optimisticLinkClick } from "@/lib/client/optimistic-nav";

export default function LibraryPage() {
  const { views, openCreateSheet, creating } = useNotebookList();
  const rows = views ?? [];

  return (
    <ScreenSection className="has-tabbar">
      <EarlyFetch urls={["/api/notebooks/views"]} />
      <div className="greet">
        <div className="greet__text">
          <p className="eyebrow">
            {views === null ? <Skeleton height={10} width={76} /> : `${rows.length} notebooks`}
          </p>
          <h1 className="h1">Library</h1>
        </div>
        <div className="greet__actions">
          <button className="icon-btn icon-btn--outline" type="button" onClick={openCreateSheet} disabled={creating} aria-busy={creating} aria-label={creating ? "Creating notebook" : "New notebook"}>
            <Icon name="plus" />
          </button>
        </div>
      </div>
      <div className="px stack--16" style={{ marginTop: 14 }}>
        <LibrarySearch>
          <>
            <p className="muted small text-pretty">
              Every notebook holds its own sources, chat, and card loop. Keep one per course.
            </p>
            <SkeletonSwap loading={views === null} skeleton={<RowSkeletonList />}>
              <div className="rows">
                {rows.length === 0 ? (
                  <div className="empty">
                    <Icon name="layers" size={26} />
                    <p className="h3">No notebooks yet</p>
                    <p className="small">Create one per course, then add a PDF, a paste, or a lecture link.</p>
                    <button className="btn btn--primary btn--sm" type="button" onClick={openCreateSheet} disabled={creating} aria-busy={creating}>
                      <Icon name="plus" size={15} /> {creating ? "Creating…" : "New notebook"}
                    </button>
                  </div>
                ) : (
                  rows.map((view) => {
                    const { notebook } = view;
                    const tone = TONES[notebook.id % TONES.length];
                    return (
                      <Link
                        key={notebook.id}
                        className="row"
                        href={`/notebooks/${notebook.id}`}
                        onClick={optimisticLinkClick(`/notebooks/${notebook.id}`)}
                      >
                        <span className={`row__tile ${tone}`} aria-hidden="true">
                          {(notebook.title.charAt(0) || "N").toUpperCase()}
                        </span>
                        <span className="row__main">
                          <span className="row__title">{notebook.title}</span>
                          <span className="row__meta">
                            {plural(view.sources, "source")} · {plural(view.cards, "card")}
                          </span>
                        </span>
                        <span className="row__trail">
                          {view.due ? <span className="badge" aria-label={`${view.due} cards due`}>{view.due}</span> : null}
                          <Icon name="chevron" size={18} />
                        </span>
                      </Link>
                    );
                  })
                )}
              </div>
            </SkeletonSwap>
          </>
        </LibrarySearch>
      </div>
    </ScreenSection>
  );
}
