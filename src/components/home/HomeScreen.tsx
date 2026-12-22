"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ScreenSection } from "@/components/ui/ScreenSection";
import { Ring } from "@/components/ui/Ring";
import { Icon, TONES, greeting, todayLabel, plural } from "@/components/ui/icons";
import { GreetingSkeleton, HeroSkeleton, RowSkeletonList } from "@/components/ui/Skeleton";
import { SkeletonSwap } from "@/components/ui/SkeletonSwap";
import { useToast } from "@/components/ui/Toast";
import { useNotebookList } from "@/lib/client/useNotebooks";
import { Avatar } from "@/components/ui/Avatar";
import { useAvatar } from "@/lib/client/avatar";
import { meCache, summaryCache } from "@/lib/client/cache";
import { authRedirectFor } from "@/lib/client/api";
import { optimisticLinkClick } from "@/lib/client/optimistic-nav";

function nameFromEmail(email: string): string {
  const prefix = email.split("@")[0] || "learner";
  const name =
    prefix.toLowerCase() === "demo"
      ? "Ada Lovelace"
      : prefix
          .split(/[._-]+/)
          .filter(Boolean)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(" ");
  return name || "learner";
}

export default function HomePage() {
  const router = useRouter();
  const { toast } = useToast();
  const { views, openCreateSheet, creating } = useNotebookList();
  const [summary, setSummary] = useState(() => summaryCache.get());
  const [me, setMe] = useState(() => meCache.get());
  const avatar = useAvatar();

  useEffect(() => {
    let active = true;
    const unsubscribeMe = meCache.subscribe((user) => {
      if (active) setMe(user);
    });
    const unsubscribeSummary = summaryCache.subscribe((stats) => {
      if (active) setSummary(stats);
    });

    void Promise.all([meCache.load(), summaryCache.load()]).catch((error) => {
      if (!active) return;
      const redirect = authRedirectFor(error);
      if (redirect) {
        router.replace(redirect);
        return;
      }
      toast("Could not load your data");
    });

    return () => {
      active = false;
      unsubscribeMe();
      unsubscribeSummary();
    };
  }, [router, toast]);

  const name = me ? nameFromEmail(me.email) : "learner";
  const due = summary?.dueTotal ?? 0;
  const rows = views ?? [];

  return (
    <ScreenSection className="has-tabbar">
      <SkeletonSwap loading={me === null} skeleton={<GreetingSkeleton />}>
        <header className="greet">
          <div className="greet__text">
            <p className="eyebrow">{todayLabel()}</p>
            <h1 className="h1">
              {greeting()},
              <br />
              {name.split(" ")[0]}
            </h1>
          </div>
          <div className="greet__actions">
            <Link className="icon-btn icon-btn--outline" href="/profile" aria-label="Profile">
              <Icon name="sliders" />
            </Link>
            <Avatar className="avatar" spec={avatar} />
          </div>
        </header>
      </SkeletonSwap>

      <div className="px stack--20" style={{ marginTop: 16 }}>
        <SkeletonSwap loading={summary === null} skeleton={<HeroSkeleton />}>
          {summary ? (
          <section className="hero" aria-label="Today's review loop">
            <div className="hero__row">
              <div>
                <p className="eyebrow">Today’s loop</p>
                <h2 className="hero__title">
                  Keep the
                  <br />
                  loop unbroken.
                </h2>
                <p className="hero__stat">
                  <Icon name="flame" size={15} />{" "}
                  {summary.streak > 0 ? `${summary.streak}-day streak` : "Review today to start a streak"}
                </p>
              </div>
              <Ring pct={summary.mastery / 100} size={96} label="mastery" />
            </div>
            <div className="hero__foot">
              <span className="small">
                {due ? `${plural(due, "card")} due today` : "All caught up"}
              </span>
              <Link className="btn btn--sm" href={due ? "/review" : "/library"}>
                {due ? "Review" : "Add material"} <Icon name="arrow" size={16} />
              </Link>
            </div>
          </section>
          ) : null}
        </SkeletonSwap>

        <section>
          <div className="section-head">
            <h2>Your notebooks</h2>
            <button className="btn btn--ghost btn--sm" type="button" onClick={openCreateSheet} disabled={creating} aria-busy={creating}>
              <Icon name="plus" size={15} /> {creating ? "Creating…" : "New"}
            </button>
          </div>
          <SkeletonSwap loading={views === null} skeleton={<RowSkeletonList />}>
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
            <div className="rows">
              {rows.map((view) => {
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
                        {view.lastQuiz ? ` · quiz ${Math.round(view.lastQuiz.score * 100)}%` : ""}
                      </span>
                    </span>
                    <span className="row__trail">
                      {view.due ? <span className="badge" aria-label={`${view.due} cards due`}>{view.due}</span> : null}
                      <Icon name="chevron" size={18} />
                    </span>
                  </Link>
                );
              })}
            </div>
            )}
          </SkeletonSwap>
        </section>
      </div>
    </ScreenSection>
  );
}
