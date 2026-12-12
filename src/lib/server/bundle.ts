import type { Client } from '@libsql/client';
import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from './auth';
import { lastQuizForNotebook, ownNotebook } from './notebooks';
import { listSources } from './ingest/ingest';
import { listCardBatches, listCardsWithReview } from './cards';

export async function notebookBundle(db: Client, req: Request, idRaw: string): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    const notebookId = Number(idRaw);
    if (!Number.isInteger(notebookId)) {
      return NextResponse.json({ error: 'unknown notebook' }, { status: 404 });
    }

    // The ownership check used to gate the four reads, adding a full database
    // round trip before the notebook could paint. They are independent, so run
    // them together; a foreign id still returns 404 without exposing its rows.
    const [notebook, sources, cards, batches, lastQuiz] = await Promise.all([
      ownNotebook(db, user.id, notebookId),
      listSources(db, notebookId),
      listCardsWithReview(db, notebookId),
      listCardBatches(db, notebookId),
      lastQuizForNotebook(db, notebookId)
    ]);
    if (!notebook) {
      return NextResponse.json({ error: 'unknown notebook' }, { status: 404 });
    }

    return NextResponse.json({
      id: notebook.id,
      title: notebook.title,
      sources,
      cards,
      batches,
      lastQuiz
    });
  } catch (error) {
    return errorResponse(error);
  }
}
