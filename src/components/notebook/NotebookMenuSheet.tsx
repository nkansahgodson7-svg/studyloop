"use client";

import { useState } from "react";
import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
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

type ExportFormat = "anki" | "csv";

/**
 * Reads the name the export endpoint chose (src/lib/server/card-export.ts).
 * RFC 5987 (filename*=UTF-8''…) wins over the ASCII fallback when both exist.
 */
function exportFileName(title: string, format: ExportFormat, header: string | null): string {
  if (header) {
    const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
    if (encoded) {
      try {
        const decoded = decodeURIComponent(encoded[1]?.trim() ?? "").replace(/^"|"$/g, "");
        if (decoded) return decoded;
      } catch {
        // Malformed escapes: fall through to the plain filename.
      }
    }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
    const fallback = plain?.[1]?.trim().replace(/^"|"$/g, "");
    if (fallback) return fallback;
  }
  const base =
    title
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "notebook";
  return `${base}-flashcards.${format === "csv" ? "csv" : "txt"}`;
}

/** Saves a fetched blob to disk through a short-lived object URL. */
function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Keep the URL alive briefly: some browsers read the blob asynchronously.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NotebookMenuSheet({ deps }: { deps: NotebookMenuDeps }) {
  const { close } = useSheet();
  const { toast } = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  async function exportCards(format: ExportFormat) {
    if (busy !== null) return; // Double-tap guard; the rows are disabled too.
    setBusy(format);
    try {
      const res = await fetch(`/api/notebooks/${deps.notebookId}/cards/export?format=${format}`);
      if (!res.ok) throw new Error(`export failed: ${res.status}`);
      const blob = await res.blob();
      saveBlob(blob, exportFileName(deps.title, format, res.headers.get("content-disposition")));
      close();
      toast(format === "anki" ? "Anki export downloaded" : "CSV export downloaded");
    } catch {
      // Stay open so the user can retry without reopening the menu.
      setBusy(null);
      toast("Could not export cards");
    }
  }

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
          <button
            className="setting-row"
            type="button"
            onClick={() => {
              // The callback navigates away; close first so the sheet does not
              // stay open across the route change.
              close();
              deps.onStartReview();
            }}
          >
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
              <button
                className="setting-row"
                type="button"
                disabled={busy !== null}
                aria-busy={busy === "anki" ? true : undefined}
                onClick={() => void exportCards("anki")}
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
                <span className="setting-row__trail">
                  {busy === "anki" ? (
                    <span className="spinner" style={{ display: "block" }} aria-hidden="true" />
                  ) : (
                    <Icon name="chevron" size={18} />
                  )}
                </span>
              </button>
              <button
                className="setting-row"
                type="button"
                disabled={busy !== null}
                aria-busy={busy === "csv" ? true : undefined}
                onClick={() => void exportCards("csv")}
              >
                <span className="setting-row__icon">
                  <Icon name="download" size={18} />
                </span>
                <span className="setting-row__main">
                  <span className="setting-row__title">Export as CSV</span>
                  <span className="setting-row__sub">For spreadsheets, Quizlet and other apps</span>
                </span>
                <span className="setting-row__trail">
                  {busy === "csv" ? (
                    <span className="spinner" style={{ display: "block" }} aria-hidden="true" />
                  ) : (
                    <Icon name="chevron" size={18} />
                  )}
                </span>
              </button>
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
