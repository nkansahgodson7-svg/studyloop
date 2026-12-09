"use client";

import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { Icon, plural } from "@/components/ui/icons";

export interface NotebookMenuDeps {
  notebookId: number;
  title: string;
  dueCount: number;
  cardCount: number;
  onAddSource: () => void;
  onGenerate: () => void;
  onStartReview: () => void;
  onDelete: () => void;
}

export function NotebookMenuSheet({ deps }: { deps: NotebookMenuDeps }) {
  const { close } = useSheet();
  return (
    <SheetFrame
      title={deps.title}
      sub="Notebook actions"
      body={
        <div className="stack--8">
          <button className="setting-row" type="button" onClick={deps.onAddSource}>
            <span className="setting-row__icon">
              <Icon name="plus" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Add a source</span>
              <span className="setting-row__sub">PDF, slides, Word, web page, paste, or YouTube</span>
            </span>
            <span className="setting-row__trail">
              <Icon name="chevron" size={18} />
            </span>
          </button>
          <button className="setting-row" type="button" onClick={deps.onGenerate}>
            <span className="setting-row__icon">
              <Icon name="sparkle" size={18} className="i-sparkle" />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Generate flashcards</span>
              <span className="setting-row__sub">From every indexed source</span>
            </span>
            <span className="setting-row__trail">
              <Icon name="chevron" size={18} />
            </span>
          </button>
          <button className="setting-row" type="button" onClick={deps.onStartReview}>
            <span className="setting-row__icon">
              <Icon name="review" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Start review</span>
              <span className="setting-row__sub">{plural(deps.dueCount, "card")} due now</span>
            </span>
            <span className="setting-row__trail">
              <Icon name="chevron" size={18} />
            </span>
          </button>
          {deps.cardCount > 0 ? (
            <>
              <a
                className="setting-row"
                href={`/api/notebooks/${deps.notebookId}/cards/export?format=anki`}
                download
              >
                <span className="setting-row__icon">
                  <Icon name="download" size={18} />
                </span>
                <span className="setting-row__main">
                  <span className="setting-row__title">Export to Anki</span>
                  <span className="setting-row__sub">
                    {plural(deps.cardCount, "card")} · import with File → Import in Anki
                  </span>
                </span>
              </a>
              <a
                className="setting-row"
                href={`/api/notebooks/${deps.notebookId}/cards/export?format=csv`}
                download
              >
                <span className="setting-row__icon">
                  <Icon name="download" size={18} />
                </span>
                <span className="setting-row__main">
                  <span className="setting-row__title">Export as CSV</span>
                  <span className="setting-row__sub">For spreadsheets, Quizlet and other apps</span>
                </span>
              </a>
            </>
          ) : null}
          <button
            className="setting-row"
            type="button"
            style={{ color: "var(--accent-ink)" }}
            onClick={deps.onDelete}
          >
            <span className="setting-row__icon" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
              <Icon name="trash" size={18} />
            </span>
            <span className="setting-row__main">
              <span className="setting-row__title">Delete notebook</span>
              <span className="setting-row__sub">Removes sources, chat, and cards</span>
            </span>
          </button>
        </div>
      }
      foot={
        <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={close}>
          Close
        </button>
      }
    />
  );
}
