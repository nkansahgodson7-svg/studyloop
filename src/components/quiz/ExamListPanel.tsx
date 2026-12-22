"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { Icon, plural } from "@/components/ui/icons";
import { RowSkeletonList } from "@/components/ui/Skeleton";
import { SkeletonSwap } from "@/components/ui/SkeletonSwap";
import type { NotebookSource } from "@/lib/client/notebook-data";
import { listQuizzes } from "@/lib/client/quiz";
import { lastSeen } from "@/lib/client/api";
import { optimisticLinkClick, startOptimisticNav } from "@/lib/client/optimistic-nav";
import { scorePercent, type QuizExamSummary } from "@/lib/quiz";
import GenerateExamSheetContent from "@/components/quiz/GenerateExamSheet";

function metaFor(exam: QuizExamSummary): string {
  // The score already shows in the trailing badge; repeating it here clips the
  // meta line at 390 px.
  return `${plural(exam.questionCount, "question")} · ${exam.timerMinutes ? `${exam.timerMinutes} min` : "untimed"}`;
}

export default function ExamListPanel({
  notebookId,
  notebookTitle,
  sources
}: {
  notebookId: number;
  notebookTitle: string;
  sources: NotebookSource[];
}) {
  const router = useRouter();
  const sheet = useSheet();
  const { toast } = useToast();
  const [exams, setExams] = useState<QuizExamSummary[] | null>(
    () => (lastSeen.get(`quizzes:${notebookId}`) as QuizExamSummary[] | undefined) ?? null
  );
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await listQuizzes(notebookId);
      lastSeen.set(`quizzes:${notebookId}`, data.quizzes);
      setExams(data.quizzes);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [notebookId]);

  useEffect(() => {
    void load();
  }, [load]);

  function openGenerate() {
    if (sources.length === 0) {
      toast("Add a source first");
      return;
    }
    sheet.open(
      <GenerateExamSheetContent
        notebookId={notebookId}
        sources={sources}
        onCreated={(examId) => {
          sheet.close();
          toast("Quiz ready");
          void load();
          const href = `/notebooks/${notebookId}/quiz/${examId}`;
          startOptimisticNav(href);
          router.push(href);
        }}
      />
    );
  }

  return (
    <div className="stack--16">
      <div className="card card--flat spread">
        <div>
          <p className="h3">{exams ? plural(exams.length, "quiz", "quizzes") : "Quizzes"}</p>
          <p className="small muted">Timed practice with a score and topic breakdown</p>
        </div>
        <button
          className="btn btn--sm btn--primary"
          type="button"
          onClick={openGenerate}
          style={{ flex: "none", whiteSpace: "nowrap" }}
        >
          <Icon name="plus" size={15} /> New quiz
        </button>
      </div>

      <SkeletonSwap loading={exams === null && !error} skeleton={<RowSkeletonList count={2} />}>
      {error ? (
        <div className="empty" style={{ borderStyle: "solid", background: "var(--surface)" }}>
          <p className="h3">Couldn’t load quizzes</p>
          <p className="small">{error}</p>
          <button className="btn btn--secondary btn--sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : exams !== null && exams.length === 0 ? (
        <div className="empty">
          <Icon name="quiz" size={26} />
          <p className="h3">No quizzes yet</p>
          <p className="small">
            Generate one from your sources: questions, a timer if you want it, and a graded review at the end.
          </p>
          <button className="btn btn--primary btn--sm" type="button" onClick={openGenerate}>
            Generate a quiz
          </button>
        </div>
      ) : (
        <div className="rows">
          {(exams ?? []).map((exam) => {
            const href = `/notebooks/${notebookId}/quiz/${exam.id}`;
            return (
              <Link
                key={exam.id}
                className="row"
                href={href}
                onClick={optimisticLinkClick(href)}
              >
                <span className="row__tile tone-sky" aria-hidden="true">
                  <Icon name="quiz" size={18} />
                </span>
                <span className="row__main">
                  <span className="row__title">{exam.title}</span>
                  <span className="row__meta">{metaFor(exam)}</span>
                </span>
                <span className="row__trail">
                  {exam.activeAttempt ? (
                    <span className="badge badge--neutral">Resume</span>
                  ) : exam.bestScore != null ? (
                    <span className="badge badge--neutral">{scorePercent(exam.bestScore)}%</span>
                  ) : null}
                  <Icon name="chevron" size={18} />
                </span>
              </Link>
            );
          })}
        </div>
      )}
      </SkeletonSwap>

      <div className="ai-note">
        <Icon name="sparkle" size={16} className="i-sparkle" /> Questions are written only from{" "}
        {notebookTitle}’s sources. Missed questions can be added to flashcards after grading.
      </div>
    </div>
  );
}
