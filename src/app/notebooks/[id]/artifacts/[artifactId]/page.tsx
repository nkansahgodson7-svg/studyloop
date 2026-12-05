"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { Icon } from "@/components/ui/icons";
import Markdown from "@/components/chat/Markdown";
import SourcesUsed from "@/components/chat/SourcesUsed";
import { authRedirectFor } from "@/lib/client/api";
import { useSmartBack } from "@/lib/client/history";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import {
  ARTIFACT_KIND_ICONS,
  ARTIFACT_KIND_LABELS,
  deleteArtifact,
  downloadMarkdown,
  loadArtifact,
  renameArtifact,
  type ArtifactDetail
} from "@/lib/client/artifacts";

type Status = "loading" | "ready" | "missing" | "failed";

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Owns its input and busy state: the sheet keeps a snapshot of its node. */
function RenameSheet({ title, onSave }: { title: string; onSave: (title: string) => Promise<void> }) {
  const [value, setValue] = useState(title);
  const [saving, setSaving] = useState(false);
  const trimmed = value.trim();
  return (
    <SheetFrame
      title="Rename"
      formId="renameArtifactForm"
      onSubmit={() => {
        if (trimmed.length === 0 || saving) return;
        setSaving(true);
        void onSave(trimmed).finally(() => setSaving(false));
      }}
      body={
        <label className="field">
          <span className="label">Title</span>
          <input
            className="input"
            value={value}
            maxLength={80}
            autoFocus
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      }
      foot={
        <button
          className="btn btn--primary btn--block"
          type="submit"
          form="renameArtifactForm"
          disabled={trimmed.length === 0 || trimmed === title || saving}
        >
          {saving ? "Saving…" : "Save title"}
        </button>
      }
    />
  );
}

export default function ArtifactPage() {
  const params = useParams<{ id: string; artifactId: string }>();
  const notebookId = Number(params.id);
  const artifactId = Number(params.artifactId);
  const router = useRouter();
  const sheet = useSheet();
  const { toast } = useToast();
  const [data, setData] = useState<ArtifactDetail | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const goBack = useSmartBack(`/notebooks/${notebookId}?tab=notes`, () => true);

  const load = useCallback(
    async (version?: number) => {
      if (!Number.isInteger(artifactId)) {
        setStatus("missing");
        return;
      }
      try {
        setData(await loadArtifact(artifactId, version));
        setStatus("ready");
      } catch (err) {
        const redirect = authRedirectFor(err);
        if (redirect) {
          router.replace(redirect);
          return;
        }
        const code = (err as { status?: number }).status;
        setError((err as Error).message);
        setStatus(code === 404 ? "missing" : "failed");
      }
    },
    [artifactId, router]
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function copy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.version.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast("Couldn’t copy. Select the text instead.");
    }
  }

  function openRename() {
    if (!data) return;
    sheet.open(
      <RenameSheet
        title={data.artifact.title}
        onSave={async (title) => {
          try {
            const artifact = await renameArtifact(artifactId, title);
            setData((prev) => (prev ? { ...prev, artifact } : prev));
            sheet.close();
          } catch {
            toast("Couldn’t rename it. Try again.");
          }
        }}
      />
    );
  }

  function confirmDelete() {
    if (!data) return;
    const title = data.artifact.title;
    sheet.open(
      <SheetFrame
        title={`Delete “${title}”?`}
        sub={ARTIFACT_KIND_LABELS[data.artifact.kind]}
        body={
          <p className="small">
            Every version is removed. The chat that made it keeps its messages.
          </p>
        }
        foot={
          <>
            <button
              className="btn btn--danger btn--block"
              type="button"
              onClick={() => {
                void (async () => {
                  try {
                    await deleteArtifact(artifactId);
                    sheet.close();
                    toast(`Deleted “${title}”`);
                    const href = `/notebooks/${notebookId}?tab=notes`;
                    startOptimisticNav(href);
                    router.replace(href);
                  } catch {
                    toast("Couldn’t delete it. Try again.");
                  }
                })();
              }}
            >
              Delete {ARTIFACT_KIND_LABELS[data.artifact.kind].toLowerCase()}
            </button>
            <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={() => sheet.close()}>
              Keep it
            </button>
          </>
        }
      />
    );
  }

  function askAboutThis() {
    if (!data) return;
    const href = data.artifact.conversationId
      ? `/notebooks/${notebookId}/chat/${data.artifact.conversationId}`
      : `/notebooks/${notebookId}/chat/new`;
    startOptimisticNav(href);
    router.push(href);
  }

  if (status === "loading") {
    return (
      <ScreenSection>
        <div className="topbar">
          <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
            <Icon name="back" />
          </button>
          <span className="topbar__title grow">Notes</span>
        </div>
        <div className="px stack--16" role="status" aria-busy="true">
          <span className="sr-only">Opening…</span>
          <Skeleton height={28} width={220} radius="var(--r-sm)" />
          <Skeleton height={12} width={140} />
          <Skeleton height={18} />
          <Skeleton height={18} />
          <Skeleton height={18} width="70%" />
          <Skeleton height={120} />
        </div>
      </ScreenSection>
    );
  }

  if (!data) {
    return (
      <ScreenSection>
        <div className="topbar">
          <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
            <Icon name="back" />
          </button>
        </div>
        <div className="px">
          <div className="empty">
            <p className="h3">{status === "missing" ? "Not found" : "Couldn’t open this"}</p>
            <p className="small">
              {status === "missing" ? "It may have been deleted." : error ?? "Check your connection and try again."}
            </p>
            {status === "missing" ? (
              <a className="btn btn--primary btn--sm" href={`/notebooks/${notebookId}?tab=notes`}>
                Back to notes
              </a>
            ) : (
              <button className="btn btn--primary btn--sm" type="button" onClick={() => void load()}>
                Try again
              </button>
            )}
          </div>
        </div>
      </ScreenSection>
    );
  }

  const { artifact, version, versions } = data;
  const isCurrent = version.version === artifact.currentVersion;

  return (
    <ScreenSection>
      <div className="topbar topbar--sticky artifact-topbar">
        <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
          <Icon name="back" />
        </button>
        <span className="topbar__title grow">{ARTIFACT_KIND_LABELS[artifact.kind]}</span>
        <button className="icon-btn" type="button" onClick={() => void copy()} aria-label="Copy as Markdown">
          <Icon name={copied ? "check" : "copy"} size={19} />
        </button>
        <button
          className="icon-btn"
          type="button"
          onClick={() => downloadMarkdown(artifact.title, version.content)}
          aria-label="Download as Markdown"
        >
          <Icon name="download" size={19} />
        </button>
        <button className="icon-btn" type="button" onClick={() => window.print()} aria-label="Print or save as PDF">
          <Icon name="file" size={19} />
        </button>
        <button className="icon-btn" type="button" onClick={confirmDelete} aria-label="Delete">
          <Icon name="trash" size={19} />
        </button>
      </div>

      <div className="px stack--16 artifact-page">
        <div className="artifact-page__head">
          <span className="artifact-card__icon" aria-hidden="true">
            <Icon name={ARTIFACT_KIND_ICONS[artifact.kind]} size={20} />
          </span>
          <div className="grow">
            <button type="button" className="artifact-page__title" onClick={openRename} aria-label="Rename">
              {artifact.title}
              <Icon name="edit" size={14} className="i-muted" />
            </button>
            <p className="small muted">
              {versions.length > 1 ? (
                <label className="artifact-page__versions">
                  <span className="sr-only">Version</span>
                  <select
                    value={version.version}
                    onChange={(event) => void load(Number(event.target.value))}
                  >
                    {versions.map((entry) => (
                      <option key={entry.version} value={entry.version}>
                        v{entry.version} of {versions.length}
                        {entry.version === artifact.currentVersion ? " (latest)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {versions.length > 1 ? " · " : ""}
              {dateLabel(version.createdAt)}
              {version.status === "stopped" ? " · stopped early" : ""}
            </p>
          </div>
        </div>

        {!isCurrent ? (
          <p className="artifact-page__note" role="note">
            You’re viewing an older version.{" "}
            <button type="button" className="link-btn" onClick={() => void load(artifact.currentVersion)}>
              Show the latest
            </button>
          </p>
        ) : null}

        <article className="artifact-doc">
          <Markdown text={version.content} />
        </article>

        <SourcesUsed sources={version.sources} />

        <button className="btn btn--ai btn--block artifact-page__ask" type="button" onClick={askAboutThis}>
          <Icon name="sparkle" size={17} /> Ask the tutor to change it
        </button>
      </div>
    </ScreenSection>
  );
}
