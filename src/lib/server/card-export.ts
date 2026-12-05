import type { Client } from '@libsql/client';
import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from './auth';
import { ownNotebook } from './notebooks';

export type ExportFormat = 'csv' | 'anki';

export interface ExportCard {
  front: string;
  back: string;
  source: string | null;
  createdAt: string;
}

/** RFC 4180 field: quoted when it holds a comma, quote or line break. */
function csvField(value: string): string {
  // A leading =, +, - or @ is read as a formula by spreadsheet apps.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function cardsToCsv(cards: ExportCard[]): string {
  const rows = [['Front', 'Back', 'Source', 'Created'].join(',')];
  for (const card of cards) {
    rows.push(
      [card.front, card.back, card.source ?? '', card.createdAt].map(csvField).join(',')
    );
  }
  // BOM so Excel opens UTF-8 (accents, math symbols) correctly.
  return `﻿${rows.join('\r\n')}\r\n`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Anki fields are HTML; line breaks become <br> and tabs (the separator) spaces. */
function ankiField(value: string): string {
  return escapeHtml(value).replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
}

/** Tags cannot contain spaces in Anki. */
export function ankiTag(title: string): string {
  const tag = title
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_:-]/gu, '');
  return tag.length > 0 ? `StudyLoop::${tag}` : 'StudyLoop';
}

/**
 * Anki's plain-text import format (File → Import). The header lines tell Anki
 * the separator, that fields are HTML, and which column holds the tags, so the
 * file imports without changing any options.
 */
export function cardsToAnki(cards: ExportCard[], notebookTitle: string): string {
  const tag = ankiTag(notebookTitle);
  const lines = ['#separator:tab', '#html:true', '#tags column:3'];
  for (const card of cards) {
    lines.push([ankiField(card.front), ankiField(card.back), tag].join('\t'));
  }
  return `${lines.join('\n')}\n`;
}

export function exportFileName(notebookTitle: string, format: ExportFormat): string {
  const base =
    notebookTitle
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'notebook';
  return `${base}-flashcards.${format === 'csv' ? 'csv' : 'txt'}`;
}

async function loadExportCards(db: Client, notebookId: number): Promise<ExportCard[]> {
  const result = await db.execute({
    sql: `SELECT c.front, c.back, c.created_at, s.title AS source_title
            FROM cards c
            LEFT JOIN sources s ON s.id = c.source_id
           WHERE c.notebook_id = ?
           ORDER BY c.created_at ASC, c.id ASC`,
    args: [notebookId]
  });
  return result.rows.map((row) => ({
    front: String(row['front']),
    back: String(row['back']),
    source: row['source_title'] == null ? null : String(row['source_title']),
    createdAt: String(row['created_at'])
  }));
}

/** GET /api/notebooks/:id/cards/export?format=csv|anki — a file download. */
export async function cardsExport(db: Client, req: Request, idRaw: string): Promise<Response> {
  try {
    const user = await requireUser(db, req);
    const notebookId = Number(idRaw);
    const notebook = Number.isInteger(notebookId) ? await ownNotebook(db, user.id, notebookId) : null;
    if (!notebook) {
      return NextResponse.json({ error: 'unknown notebook' }, { status: 404 });
    }
    const requested = new URL(req.url).searchParams.get('format') ?? 'csv';
    if (requested !== 'csv' && requested !== 'anki') {
      return NextResponse.json({ error: 'format must be csv or anki' }, { status: 400 });
    }
    const format: ExportFormat = requested;
    const cards = await loadExportCards(db, notebookId);
    const body = format === 'csv' ? cardsToCsv(cards) : cardsToAnki(cards, notebook.title);
    const fileName = exportFileName(notebook.title, format);
    return new Response(body, {
      headers: {
        'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'cache-control': 'no-store'
      }
    });
  } catch (error) {
    return errorResponse(error);
  }
}
