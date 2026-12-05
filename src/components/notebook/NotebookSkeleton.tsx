"use client";

import { ScreenSection } from "@/components/ui/ScreenSection";
import { RowSkeletonList, Skeleton } from "@/components/ui/Skeleton";
import { Icon } from "@/components/ui/icons";
import { useSmartBack } from "@/lib/client/history";

/** Where notebook "Back" may return through history instead of going home. */
export function notebookBackAllowed(from: string): boolean {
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
  return !/^\/notebooks\/\d+\/chat(?:\/|$)/.test(from) && !/^\/notebooks\/\d+\/quiz(?:\/|$)/.test(from);
}

export function useNotebookBack(): () => void {
  return useSmartBack("/", notebookBackAllowed);
}

/**
 * The notebook overview while it loads. Shown both by the route's loading.tsx
 * (the instant a notebook is tapped, before the server answers) and by the page
 * while its data arrives, so the two read as one screen settling in.
 */
export function NotebookSkeleton({ onBack }: { onBack?: () => void }) {
  const fallbackBack = useNotebookBack();
  return (
    <ScreenSection>
      <div className="topbar">
        <button className="icon-btn" type="button" onClick={onBack ?? fallbackBack} aria-label="Back">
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
