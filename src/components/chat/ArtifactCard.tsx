"use client";

import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icons";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import {
  ARTIFACT_KIND_ICONS,
  ARTIFACT_KIND_LABELS,
  type ArtifactKind
} from "@/lib/client/artifacts";

/** The last few lines of a document still being written, as plain text. */
function liveTail(text: string): string {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/\\[()[\]]|\$\$?/g, "").replace(/^\s*>\s?/, "").replace(/[*_`|]/g, "").trim())
    .filter((line) => line.length > 0);
  return lines.slice(-3).join(" · ");
}

function wordCount(text: string): number {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

/**
 * A study guide, notes, sheet or table the tutor wrote, shown in the chat as
 * a card. While it is being written the card grows a live preview; once saved
 * it opens the full document.
 */
export default function ArtifactCard({
  notebookId,
  id,
  kind,
  title,
  version,
  preview,
  writing = false,
  liveText = ""
}: {
  notebookId: number;
  id: number | null;
  kind: ArtifactKind;
  title: string;
  version?: number;
  preview?: string;
  writing?: boolean;
  liveText?: string;
}) {
  const router = useRouter();
  const label = ARTIFACT_KIND_LABELS[kind];
  const href = id != null ? `/notebooks/${notebookId}/artifacts/${id}` : null;
  const words = wordCount(liveText);

  function open() {
    if (!href || writing) return;
    startOptimisticNav(href);
    router.push(href);
  }

  return (
    <div className={`artifact-card${writing ? " artifact-card--writing" : ""}`}>
      <div className="artifact-card__head">
        <span className="artifact-card__icon" aria-hidden="true">
          <Icon name={ARTIFACT_KIND_ICONS[kind]} size={18} />
        </span>
        <span className="artifact-card__main">
          <span className="artifact-card__title">{title || label}</span>
          <span className="artifact-card__meta">
            {label}
            {version && version > 1 ? ` · v${version}` : ""}
            {writing ? ` · Writing… ${words > 0 ? `${words} words` : ""}` : ""}
          </span>
        </span>
      </div>
      <p className="artifact-card__preview" aria-live={writing ? "polite" : undefined}>
        {writing ? liveTail(liveText) || "Starting…" : preview}
      </p>
      {href && !writing ? (
        <button type="button" className="btn btn--sm btn--primary artifact-card__open" onClick={open}>
          Open
        </button>
      ) : null}
    </div>
  );
}
