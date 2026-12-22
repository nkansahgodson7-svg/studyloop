"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icons";
import { SkeletonSwap } from "@/components/ui/SkeletonSwap";
import { authRedirectFor, lastSeen } from "@/lib/client/api";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import {
  ARTIFACT_KIND_ICONS,
  ARTIFACT_KIND_LABELS,
  loadArtifacts,
  type ArtifactSummary
} from "@/lib/client/artifacts";

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Study guides, notes, sheets and tables the tutor wrote in this notebook's chats. */
export default function NotesPanel({ notebookId }: { notebookId: number }) {
  const router = useRouter();
  const [items, setItems] = useState<ArtifactSummary[] | null>(
    () => (lastSeen.get(`notes:${notebookId}`) as ArtifactSummary[] | undefined) ?? null
  );
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await loadArtifacts(notebookId);
      lastSeen.set(`notes:${notebookId}`, next);
      setItems(next);
      setError(null);
    } catch (err) {
      const redirect = authRedirectFor(err);
      if (redirect) {
        router.replace(redirect);
        return;
      }
      setError((err as Error).message);
      setItems([]);
    }
  }, [notebookId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  function go(href: string) {
    startOptimisticNav(href);
    router.push(href);
  }

  return (
    <div className="stack--16">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <h2>Notes</h2>
        {items && items.length > 0 ? (
          <span className="badge badge--neutral">{items.length}</span>
        ) : null}
      </div>

      {error ? (
        <p className="small chat-drawer__error" role="alert">
          {error}
          <button className="chat-error__retry" type="button" onClick={() => void load()}>
            Retry
          </button>
        </p>
      ) : null}

      <SkeletonSwap
        loading={items === null}
        skeleton={
          <div className="stack--8" role="status" aria-busy="true">
            <span className="sr-only">Loading notes…</span>
            <div className="skeleton" style={{ height: 66 }} />
            <div className="skeleton" style={{ height: 66 }} />
          </div>
        }
      >
      {items !== null && items.length === 0 && !error ? (
        <div className="empty">
          <p className="h3">No notes yet</p>
          <p className="small">
            Ask the tutor for a study guide, revision notes or a cheat sheet, and it’ll be saved here.
          </p>
          <button
            className="btn btn--ai btn--sm"
            type="button"
            onClick={() => go(`/notebooks/${notebookId}/chat/new`)}
          >
            <Icon name="sparkle" size={15} /> Start a chat
          </button>
        </div>
      ) : (
        <div className="rows">
          {(items ?? []).map((item) => (
            <button
              key={item.id}
              type="button"
              className="row chat-row"
              onClick={() => go(`/notebooks/${notebookId}/artifacts/${item.id}`)}
            >
              <span className="row__tile tone-butter">
                <Icon name={ARTIFACT_KIND_ICONS[item.kind]} size={18} />
              </span>
              <span className="row__main">
                <span className="row__title">{item.title}</span>
                <span className="row__meta">
                  {ARTIFACT_KIND_LABELS[item.kind]}
                  {item.currentVersion > 1 ? ` · v${item.currentVersion}` : ""} · {dateLabel(item.updatedAt)}
                </span>
              </span>
              <Icon name="chevron" size={16} className="i-muted" />
            </button>
          ))}
        </div>
      )}
      </SkeletonSwap>
    </div>
  );
}
