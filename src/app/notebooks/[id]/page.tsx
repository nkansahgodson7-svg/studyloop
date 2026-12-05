"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { Icon, TONES, plural } from "@/components/ui/icons";
import { RowSkeletonList, Skeleton } from "@/components/ui/Skeleton";
import { useSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { SheetFrame } from "@/components/ui/Sheet";
import AddSourceSheetContent from "@/components/notebook/AddSourceSheet";
import ChatListPanel from "@/components/chat/ChatListPanel";
import { NotebookMenuSheet } from "@/components/notebook/NotebookMenuSheet";
import GenerateCardsSheetContent from "@/components/notebook/GenerateCardsSheet";
import SourcePreviewSheetContent from "@/components/notebook/SourcePreviewSheet";
import ExamListPanel from "@/components/quiz/ExamListPanel";
import { sourceDisplay, sourceMetaDisplay } from "@/lib/client/source-display";
import { dueCount, loadNotebook, type NotebookBundle, type NotebookCard } from "@/lib/client/notebook-data";
import { scorePercent } from "@/lib/quiz";
import { authRedirectFor } from "@/lib/client/api";
import { startOptimisticNav } from "@/lib/client/optimistic-nav";
import { notebookViewsCache, summaryCache } from "@/lib/client/cache";
import { useSmartBack } from "@/lib/client/history";

type Tab = "overview" | "chat" | "cards" | "quiz";

/**
 * `bundle === null` alone cannot tell "still fetching" from "no such notebook",
 * so the screen used to paint the not-found panel for the whole duration of the
 * bundle request. Track the load explicitly instead.
 */
type LoadStatus = "loading" | "ready" | "missing" | "failed";

/**
 * Owns its busy state: the sheet keeps a snapshot of the node it was opened
 * with, so the confirm button has to re-render itself to show progress.
 */
function DeleteNotebookSheet({ title, onConfirm }: { title: string; onConfirm: () => Promise<void> }) {
  const [deleting, setDeleting] = useState(false);

  return (
    <SheetFrame
      title="Delete notebook"
      sub={title}
      body={
        <p className="small text-pretty" style={{ color: "var(--ink-2)" }}>
          This removes its sources, chat history, and flashcards. It cannot be undone.
        </p>
      }
      foot={
        <button
          className="btn btn--danger btn--block"
          type="button"
          disabled={deleting}
          aria-busy={deleting}
          onClick={() => {
            if (deleting) return;
            setDeleting(true);
            void onConfirm().finally(() => setDeleting(false));
          }}
        >
          {deleting ? (
            <>
              <span className="spinner" /> Deleting…
            </>
          ) : (
            "Delete notebook"
          )}
        </button>
      }
    />
  );
}

function DeleteSourceSheet({ title, onConfirm }: { title: string; onConfirm: () => Promise<void> }) {
  const [deleting, setDeleting] = useState(false);

  return (
    <SheetFrame
      title="Delete source"
      sub={title}
      body={
        <p className="small text-pretty" style={{ color: "var(--ink-2)" }}>
          Chat and new cards will stop using it. Flashcards already made from it stay in this notebook. It cannot be
          undone.
        </p>
      }
      foot={
        <button
          className="btn btn--danger btn--block"
          type="button"
          disabled={deleting}
          aria-busy={deleting}
          onClick={() => {
            if (deleting) return;
            setDeleting(true);
            void onConfirm().finally(() => setDeleting(false));
          }}
        >
          {deleting ? (
            <>
              <span className="spinner" /> Deleting…
            </>
          ) : (
            "Delete source"
          )}
        </button>
      }
    />
  );
}

function SourceRowView({
  source,
  notebookId,
  onDelete
}: {
  source: NotebookBundle["sources"][number];
  notebookId: number;
  onDelete: () => void;
}) {
  const { toast } = useToast();
  const { open, close } = useSheet();
  const display = sourceDisplay(source);
  const meta = sourceMetaDisplay(source.meta);

  async function remove() {
    try {
      const res = await fetch(`/api/notebooks/${notebookId}/sources/${source.id}`, { method: "DELETE" });
      if (res.ok || res.status === 404) {
        close();
        toast("Source deleted");
        onDelete();
      } else {
        toast("Could not delete the source. Try again.");
      }
    } catch {
      toast("Could not reach StudyLoop. Check your connection and try again.");
    }
  }

  return (
    <div className="row source-row">
      <button
        className="source-row__open"
        type="button"
        onClick={() => open(<SourcePreviewSheetContent notebookId={notebookId} source={source} />)}
      >
        <span className={`row__tile ${display.tone}`}>
          <Icon name={display.glyph} size={21} />
        </span>
        <span className="row__main">
          <span className="row__title">{source.title}</span>
          <span className="row__meta">
            <span className="source-row__sub">
              {display.label}
              {meta ? (
                <>
                  <span className="dot" />
                  {meta}
                </>
              ) : null}
            </span>
          </span>
        </span>
      </button>
      <button
        className="icon-btn icon-btn--outline"
        type="button"
        aria-label={`Delete ${source.title}`}
        title="Delete source"
        onClick={() => open(<DeleteSourceSheet title={source.title} onConfirm={remove} />)}
      >
        <Icon name="trash" size={16} />
      </button>
    </div>
  );
}

function CardRowView({ card }: { card: NotebookCard }) {
  const due = new Date(card.due).getTime() - Date.now();
  // Short chip text, full words for screen readers and the tooltip.
  const state =
    due <= 0
      ? { text: "Due", label: "Due now", cls: "" }
      : due < 3600000
        ? { text: `in ${Math.ceil(due / 60000)}m`, label: `Due in ${plural(Math.ceil(due / 60000), "minute")}`, cls: "badge--neutral" }
        : due < 86400000
          ? { text: `in ${Math.round(due / 3600000)}h`, label: `Due in ${plural(Math.round(due / 3600000), "hour")}`, cls: "badge--neutral" }
          : { text: `in ${Math.round(due / 86400000)}d`, label: `Due in ${plural(Math.round(due / 86400000), "day")}`, cls: "badge--neutral" };
  return (
    <div className="card-row">
      <div className="card-row__body">
        <p className="card-row__front">{card.front}</p>
        <p className="card-row__back">{card.back}</p>
      </div>
      <span className={`card-row__state badge ${state.cls}`} title={state.label} aria-label={state.label}>
        {state.text}
      </span>
    </div>
  );
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function relativeBatchDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (sameCalendarDay(date, now)) return `Today · ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameCalendarDay(date, yesterday)) return `Yesterday · ${time}`;
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  if (date.getFullYear() !== now.getFullYear()) options.year = "numeric";
  return `${date.toLocaleDateString([], options)} · ${time}`;
}

function BatchGroup({
  title,
  sub,
  focus,
  count,
  onPractice,
  children
}: {
  title: string;
  sub: string;
  focus?: string | null;
  count: number;
  onPractice?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`batch-group${open ? " is-open" : ""}`}>
      <div className="batch-group__head">
        <button
          className="batch-group__toggle"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="batch-group__chevron" aria-hidden="true">
            <Icon name="chevron" size={16} />
          </span>
          <span className="batch-group__meta">
            <span className="batch-group__date">{title}</span>
            <span className="batch-group__summary">{sub}</span>
            {focus ? <span className="batch-group__focus">Focus: {focus}</span> : null}
          </span>
          <span className="badge badge--neutral">{plural(count, "card")}</span>
        </button>
        {onPractice ? (
          <button className="btn btn--sm btn--secondary" type="button" onClick={onPractice}>
            Practice
          </button>
        ) : null}
      </div>
      {open ? <div className="batch-group__cards">{children}</div> : null}
    </section>
  );
}

function CardsPanelView({
  bundle,
  onReview,
  onPractice,
  onPracticeBatch,
  onGenerate
}: {
  bundle: NotebookBundle;
  onReview: () => void;
  onPractice: () => void;
  onPracticeBatch: (batchId: number) => void;
  onGenerate: () => void;
}) {
  const due = dueCount(bundle.cards);
  const batches = (bundle.batches ?? [])
    .map((batch) => ({
      batch,
      cards: bundle.cards.filter((card) => card.batchId === batch.id)
    }))
    .filter((group) => group.cards.length > 0);
  const manual = bundle.cards.filter((card) => card.batchId == null && !card.generatedAt);
  const legacy = bundle.cards.filter((card) => card.batchId == null && Boolean(card.generatedAt));

  return (
    <div className="stack--16">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <h2>Flashcards</h2>
        <span className="badge badge--neutral">{plural(bundle.cards.length, "card")}</span>
      </div>
      {/* Once cards exist, Review is this tab's one loud action; generating more is secondary. */}
      <button
        className={`btn btn--block ${bundle.cards.length === 0 ? "btn--ai" : "btn--secondary"}`}
        type="button"
        onClick={onGenerate}
      >
        <Icon name="sparkle" size={16} /> Generate from sources
      </button>
      {bundle.cards.length === 0 ? (
        <div className="empty">
          <p className="h3">No cards yet</p>
          <p className="small">Generate a first set from your sources, then review them daily.</p>
        </div>
      ) : (
        <div className="stack--16">
          {batches.map(({ batch, cards }) => (
            <BatchGroup
              key={batch.id}
              title={relativeBatchDate(batch.createdAt)}
              sub={batch.sourceSummary}
              focus={batch.focus}
              count={cards.length}
              onPractice={() => onPracticeBatch(batch.id)}
            >
              <div className="stack--8">
                {cards.map((card) => (
                  <CardRowView key={card.id} card={card} />
                ))}
              </div>
            </BatchGroup>
          ))}
          {manual.length > 0 ? (
            <BatchGroup title="Manual" sub="Cards you added by hand" count={manual.length}>
              <div className="stack--8">
                {manual.map((card) => (
                  <CardRowView key={card.id} card={card} />
                ))}
              </div>
            </BatchGroup>
          ) : null}
          {legacy.length > 0 ? (
            <BatchGroup title="Generated" sub="Older generated cards" count={legacy.length}>
              <div className="stack--8">
                {legacy.map((card) => (
                  <CardRowView key={card.id} card={card} />
                ))}
              </div>
            </BatchGroup>
          ) : null}
        </div>
      )}
      <div style={{ position: "sticky", bottom: "calc(12px + env(safe-area-inset-bottom))", paddingTop: 6 }}>
        <button className="btn btn--primary btn--block" type="button" onClick={due ? onReview : onPractice}>
          {due ? `Review ${plural(due, "card")}` : "Practice all cards"}
        </button>
      </div>
    </div>
  );
}

export default function NotebookScreen() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const sheet = useSheet();
  const { toast } = useToast();
  const id = Number(params.id);
  const [bundle, setBundle] = useState<NotebookBundle | null>(null);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const requestedAddSource = useRef(search.get("addSource") === "1");
  const autoOpenedSource = useRef(false);
  const [tab, setTab] = useState<Tab>((search.get("tab") as Tab) || "overview");

  const goBack = useSmartBack("/", (from) => {
    if (
      from.startsWith("/onboarding") ||
      from.startsWith("/login") ||
      from.startsWith("/signup") ||
      from.startsWith("/change-password") ||
      from.startsWith("/account-disabled")
    ) {
      return false;
    }
    // Chat and quiz screens are children of this notebook, never its parent;
    // returning to them would make notebook back bounce into a child.
    return (
      !/^\/notebooks\/\d+\/chat(?:\/|$)/.test(from) &&
      !/^\/notebooks\/\d+\/quiz(?:\/|$)/.test(from)
    );
  });

  useEffect(() => {
    const value = search.get("tab");
    if (value === "overview" || value === "chat" || value === "cards" || value === "quiz") setTab(value);
  }, [search]);

  function chooseTab(value: Tab) {
    setTab(value);
    router.replace(`/notebooks/${id}${value === "overview" ? "" : `?tab=${value}`}`);
  }

  const reload = useCallback(
    async (_silent = false) => {
      if (!Number.isInteger(id)) {
        setStatus("missing");
        return;
      }
      // A silent refresh keeps what is already on screen; only a first load
      // swaps the page out for the skeleton.
      if (!_silent) setStatus("loading");
      try {
        // Silent refreshes follow a mutation, so they must bypass the cache.
        const next = await loadNotebook(id, { force: _silent });
        setBundle(next);
        setStatus("ready");
      } catch (error) {
        const code = (error as { status?: number }).status;
        const redirect = authRedirectFor(error);
        if (redirect) {
          router.replace(redirect);
          return;
        }
        if (_silent) return;
        setBundle(null);
        setStatus(code === 404 ? "missing" : "failed");
      }
    },
    [id, router]
  );

  useEffect(() => {
    void reload();
  }, [id, reload]);

  const handleSourceDeleted = useCallback(() => {
    void reload(true);
    void notebookViewsCache.load({ force: true }).catch(() => undefined);
    summaryCache.invalidate();
  }, [reload]);

  function openAddSource() {
    if (!bundle) return;
    sheet.open(<AddSourceSheetContent notebookId={id} notebookTitle={bundle.title} onSuccess={() => {
      sheet.close();
      toast("Source added");
      void notebookViewsCache.load({ force: true }).catch(() => undefined);
      void reload(true);
    }} />);
  }

  // Onboarding lands here with ?addSource=1 so the first notebook opens directly
  // into the add-source sheet. Strip it before the bundle finishes loading so a
  // refresh cannot reopen the sheet, then open it once there is a title to show.
  useEffect(() => {
    if (!requestedAddSource.current) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("addSource");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
  }, []);

  // Search results link here with ?source=<id> to open that source's preview.
  const requestedSourceId = useRef(Number(search.get("source")) || null);
  useEffect(() => {
    const sourceId = requestedSourceId.current;
    if (sourceId == null || !bundle) return;
    requestedSourceId.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("source");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    const source = bundle.sources.find((candidate) => candidate.id === sourceId);
    if (source) sheet.open(<SourcePreviewSheetContent notebookId={id} source={source} />);
  }, [bundle, id, sheet]);

  useEffect(() => {
    if (!requestedAddSource.current || autoOpenedSource.current || !bundle) return;
    autoOpenedSource.current = true;
    openAddSource();
  }, [bundle, openAddSource]);

  function openMenu() {
    if (!bundle) return;
    sheet.open(
      <NotebookMenuSheet
        deps={{
          notebookId: id,
          title: bundle.title,
          dueCount: dueCount(bundle.cards),
          cardCount: bundle.cards.length,
          onAddSource: openAddSource,
          onGenerate: handleGenerate,
          onStartReview: startReview,
          onDelete: confirmDelete
        }}
      />
    );
  }

  function confirmDelete() {
    sheet.open(<DeleteNotebookSheet title={bundle?.title ?? ""} onConfirm={performDelete} />);
  }

  async function performDelete() {
    try {
      const res = await fetch(`/api/notebooks/${id}`, { method: "DELETE" });
      if (res.ok || res.status === 404) {
        sheet.close();
        toast("Notebook deleted");
        const current = notebookViewsCache.get();
        if (current) notebookViewsCache.set(current.filter((view) => view.notebook.id !== id));
        else notebookViewsCache.invalidate();
        summaryCache.invalidate();
        startOptimisticNav("/library");
        router.push("/library");
      } else {
        sheet.close();
        toast("Could not delete notebook");
      }
    } catch {
      sheet.close();
      toast("Could not delete notebook");
    }
  }

  function startReview() {
    const href = `/review/session?notebook=${id}`;
    startOptimisticNav(href);
    router.push(href);
  }

  function handleGenerate() {
    if (!bundle) return;
    if (bundle.sources.length === 0) {
      toast("Add a source first");
      return;
    }
    sheet.open(
      <GenerateCardsSheetContent
        notebookId={id}
        sources={bundle.sources}
        onCommitted={(count) => {
          sheet.close();
          setTab("cards");
          toast(`${count} ${count === 1 ? "card" : "cards"} added`);
          void notebookViewsCache.load({ force: true }).catch(() => undefined);
          summaryCache.invalidate();
          void reload(true);
        }}
      />
    );
  }

  if (status === "loading") {
    return (
      <ScreenSection>
        <div className="topbar">
          <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
            <Icon name="back" />
          </button>
          <span className="topbar__title grow">Notebook</span>
        </div>
        {/* Mirrors the overview layout (hero, segmented tabs, summary card,
            sources) so the load reads as one screen settling in, not a jump
            from a generic placeholder. */}
        <div role="status" aria-busy="true">
          <span className="sr-only">Opening notebook…</span>
          <div className="nb-hero">
            <Skeleton height={58} width={58} radius="18px" />
            <div className="nb-hero__main">
              <Skeleton height={24} width={168} radius="var(--r-sm)" />
              <Skeleton height={11} width={132} />
            </div>
          </div>
          <div className="px">
            <div className="segmented">
              <Skeleton height={44} radius="var(--r-pill)" />
              <Skeleton height={44} radius="var(--r-pill)" />
              <Skeleton height={44} radius="var(--r-pill)" />
              <Skeleton height={44} radius="var(--r-pill)" />
            </div>
          </div>
          <div className="tabpanel px stack--16">
            <div className="card card--flat spread">
              <div className="stack--6">
                <Skeleton height={16} width={112} />
                <Skeleton height={11} width={152} />
              </div>
              <Skeleton height={34} width={86} radius="var(--r-pill)" />
            </div>
            <div className="section-head">
              <h2>Sources</h2>
            </div>
            <RowSkeletonList count={2} />
          </div>
        </div>
      </ScreenSection>
    );
  }

  if (!bundle) {
    const missing = status === "missing";
    return (
      <ScreenSection>
        <div className="topbar">
          <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
            <Icon name="back" />
          </button>
        </div>
        <div className="px">
          <div className="empty">
            <p className="h3">{missing ? "Notebook not found" : "Couldn’t open this notebook"}</p>
            <p className="small">
              {missing ? "It may have been deleted. Head back to your library." : "Check your connection and try again."}
            </p>
            {missing ? (
              <a className="btn btn--primary btn--sm" href="/library">
                Open library
              </a>
            ) : (
              <button className="btn btn--primary btn--sm" type="button" onClick={() => void reload()}>
                Try again
              </button>
            )}
          </div>
        </div>
      </ScreenSection>
    );
  }

  const due = dueCount(bundle.cards);
  const tone = TONES[id % TONES.length];
  const tabs: Array<[Tab, string]> = [
    ["overview", "Overview"],
    ["chat", "Chat"],
    ["cards", "Cards"],
    ["quiz", "Quiz"]
  ];

  return (
    <ScreenSection>
      <div className="topbar">
        <button className="icon-btn" type="button" onClick={goBack} aria-label="Back">
          <Icon name="back" />
        </button>
        <span className="topbar__title grow">{bundle.title}</span>
        <button className="icon-btn" type="button" onClick={openMenu} aria-label="Notebook options">
          <Icon name="dots" size={20} className="i-dots" />
        </button>
      </div>

      <div className="nb-hero">
        <span className={`nb-hero__badge ${tone}`} aria-hidden="true">
          {(bundle.title.charAt(0) || "N").toUpperCase()}
        </span>
        <div className="nb-hero__main">
          <h1 className="nb-hero__title">{bundle.title}</h1>
          <p className="nb-hero__meta">
            {plural(bundle.sources.length, "source")} · {plural(bundle.cards.length, "card")}
            {due ? ` · ${due} due` : ""}
          </p>
        </div>
      </div>

      <div className="px">
        <div className="segmented" role="tablist" aria-label="Notebook sections">
          {tabs.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? "is-active" : ""}
              onClick={() => chooseTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="tabpanel px">
        {tab === "overview" ? (
          <OverviewPanelView
            bundle={bundle}
            due={due}
            onAdd={openAddSource}
            onReview={startReview}
            onQuiz={() => chooseTab("quiz")}
            onDeleteSource={handleSourceDeleted}
          />
        ) : tab === "chat" ? (
          <ChatListPanel
            notebookId={id}
            notebookTitle={bundle.title}
            hasSources={bundle.sources.length > 0}
          />
        ) : tab === "cards" ? (
          <CardsPanelView
            bundle={bundle}
            onReview={startReview}
            onPractice={() => {
              const href = `/review/session?notebook=${id}&practice=1`;
              startOptimisticNav(href);
              router.push(href);
            }}
            onPracticeBatch={(batchId) => {
              const href = `/review/session?notebook=${id}&batch=${batchId}`;
              startOptimisticNav(href);
              router.push(href);
            }}
            onGenerate={handleGenerate}
          />
        ) : (
          <ExamListPanel notebookId={id} notebookTitle={bundle.title} sources={bundle.sources} />
        )}
      </div>
    </ScreenSection>
  );
}

function OverviewPanelView({
  bundle,
  due,
  onAdd,
  onReview,
  onQuiz,
  onDeleteSource
}: {
  bundle: NotebookBundle;
  due: number;
  onAdd: () => void;
  onReview: () => void;
  onQuiz: () => void;
  onDeleteSource: () => void;
}) {
  return (
    <div className="stack--16">
      <div className="card card--flat spread">
        <div>
          <p className="h3">{due ? `${plural(due, "card")} due` : "No cards due"}</p>
          <p className="small muted">
            {plural(bundle.cards.length, "card")} in this notebook · {plural(bundle.sources.length, "source")}
          </p>
        </div>
        <button className={`btn btn--sm ${due ? "btn--primary" : "btn--secondary"}`} type="button" onClick={onReview}>
          {due ? "Review" : "Practice"}
        </button>
      </div>

      {bundle.lastQuiz ? (
        <button className="row" type="button" onClick={onQuiz}>
          <span className="row__tile tone-sky" aria-hidden="true">
            <Icon name="quiz" size={18} />
          </span>
          <span className="row__main">
            <span className="row__title">{bundle.lastQuiz.title}</span>
            <span className="row__meta">
              Latest quiz · {scorePercent(bundle.lastQuiz.score)}%{" "}
              {bundle.lastQuiz.at
                ? `· ${new Date(bundle.lastQuiz.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                : ""}
            </span>
          </span>
          <span className="row__trail">
            <Icon name="chevron" size={18} />
          </span>
        </button>
      ) : null}

      <section>
        <div className="section-head">
          <h2>Sources</h2>
          <button className="btn btn--sm btn--secondary" type="button" onClick={onAdd}>
            <Icon name="plus" size={15} /> Add
          </button>
        </div>
        {bundle.sources.length ? (
          <div className="rows">
            {bundle.sources.map((source) => (
              <SourceRowView
                key={source.id}
                source={source}
                notebookId={bundle.id}
                onDelete={onDeleteSource}
              />
            ))}
          </div>
        ) : (
          <div className="empty">
            <p className="h3">No sources yet</p>
            <p className="small">Add a PDF, paste your notes, or link a lecture.</p>
            <button className="btn btn--secondary btn--sm" type="button" onClick={onAdd}>
              Add a source
            </button>
          </div>
        )}
      </section>

      <div className="ai-note">
        <Icon name="sparkle" size={16} className="i-sparkle" /> Open Chat to ask across all{" "}
        {plural(bundle.sources.length, "source")} — answers show which sources they used.
      </div>
    </div>
  );
}
