import type { Client } from '@libsql/client';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { errorResponse, requireUser } from '../auth';
import { ownNotebook } from '../notebooks';
import { INGEST_LIMIT, rateLimitResponse } from '../ratelimit';
import { ingestTextSource } from './ingest';

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;
const MIN_TEXT_CHARS = 200;
const MAX_TEXT_CHARS = 2_000_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; StudyLoop/1.0; +https://studyloop.app)';

export class WebFetchError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Address checks (SSRF guard)
// ---------------------------------------------------------------------------

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const BLOCKED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
];

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const value = ipv4ToInt(address);
    return BLOCKED_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (value & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    // IPv4-mapped / -compatible addresses: judge the embedded IPv4 address.
    const mapped = lower.match(/^(?:0*:)*(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedAddress(mapped[1]!);
    if (lower === '::' || lower === '::1') return true;
    const first = parseInt(lower.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (lower.startsWith('64:ff9b:') || lower.startsWith('2001:db8:')) return true;
    return false;
  }
  return true;
}

/**
 * DNS lookup used for the actual connection, so the address that is checked
 * is the address that is dialled (no DNS-rebinding gap between check and use).
 */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, '', 0);
      return;
    }
    const list = (addresses as LookupAddress[]).filter((entry) => !isBlockedAddress(entry.address));
    if (list.length === 0) {
      callback(
        Object.assign(new Error('address not allowed'), { code: 'EADDRBLOCKED' }),
        '',
        0
      );
      return;
    }
    if (options.all) {
      (callback as unknown as (err: null, addresses: LookupAddress[]) => void)(null, list);
    } else {
      callback(null, list[0]!.address, list[0]!.family);
    }
  });
};

export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new WebFetchError('Enter a full web address, starting with https://', 400);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new WebFetchError('Only http and https links can be added.', 400);
  }
  if (url.username || url.password) {
    throw new WebFetchError('Links with a username or password are not supported.', 400);
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new WebFetchError('Only links on the standard web ports can be added.', 400);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isBlockedAddress(host)) {
    throw new WebFetchError('That address is not on the public internet.', 400);
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new WebFetchError('That address is not on the public internet.', 400);
  }
  return url;
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

export interface FetchedPage {
  url: string;
  contentType: string;
  body: string;
}

export type PageFetcher = (url: URL) => Promise<FetchedPage>;

function decode(stream: Readable, encoding: string | undefined): Readable {
  switch ((encoding ?? '').trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return stream.pipe(createGunzip());
    case 'deflate':
      return stream.pipe(createInflate());
    case 'br':
      return stream.pipe(createBrotliDecompress());
    default:
      return stream;
  }
}

function charsetOf(contentType: string): string {
  const match = contentType.match(/charset=["']?([\w-]+)/i);
  const charset = match?.[1]?.toLowerCase() ?? 'utf-8';
  try {
    new TextDecoder(charset);
    return charset;
  } catch {
    return 'utf-8';
  }
}

function requestOnce(url: URL): Promise<{ status: number; location?: string; page?: FetchedPage }> {
  // IP literals skip DNS (and so `guardedLookup`), so check them directly.
  const literal = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) && isBlockedAddress(literal)) {
    return Promise.reject(new WebFetchError('That address is not on the public internet.', 400));
  }
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup,
        timeout: TIMEOUT_MS,
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'accept-encoding': 'gzip, deflate, br',
          'accept-language': 'en;q=0.9,*;q=0.5'
        }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          resolve({ status, location: res.headers.location });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          resolve({ status });
          return;
        }
        const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
        const declared = Number(res.headers['content-length'] ?? 0);
        if (declared > MAX_BYTES) {
          res.destroy();
          reject(new WebFetchError('That page is too large to import (over 3 MB).', 413));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const stream = decode(res, res.headers['content-encoding']);
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            res.destroy();
            stream.destroy();
            reject(new WebFetchError('That page is too large to import (over 3 MB).', 413));
            return;
          }
          chunks.push(chunk);
        });
        stream.on('error', () => reject(new WebFetchError('Could not read that page.', 502)));
        stream.on('end', () => {
          const body = new TextDecoder(charsetOf(contentType)).decode(Buffer.concat(chunks));
          resolve({ status, page: { url: url.toString(), contentType, body } });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new WebFetchError('That site took too long to respond.', 504));
    });
    req.on('error', (error: NodeJS.ErrnoException) => {
      if (error instanceof WebFetchError) {
        reject(error);
      } else if (error.code === 'EADDRBLOCKED') {
        reject(new WebFetchError('That address is not on the public internet.', 400));
      } else if (error.code === 'ENOTFOUND') {
        reject(new WebFetchError('That website could not be found. Check the link.', 422));
      } else {
        reject(new WebFetchError('Could not reach that website.', 502));
      }
    });
    req.end();
  });
}

/** Fetches a public web page, re-checking every redirect target. */
export const fetchPublicPage: PageFetcher = async (start) => {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const result = await requestOnce(url);
    if (result.page) return result.page;
    if (result.location) {
      url = parsePublicUrl(new URL(result.location, url).toString());
      continue;
    }
    if (result.status === 401 || result.status === 403) {
      throw new WebFetchError('That page needs a login or blocks automated readers. Paste its text instead.', 422);
    }
    if (result.status === 404) {
      throw new WebFetchError('That page was not found (404). Check the link.', 422);
    }
    throw new WebFetchError(`That site returned an error (${result.status}).`, 502);
  }
  throw new WebFetchError('That link redirects too many times.', 422);
};

// ---------------------------------------------------------------------------
// HTML → readable text
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·',
  copy: '©', reg: '®', trade: '™', deg: '°', times: '×', divide: '÷', plusmn: '±',
  minus: '−', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞', sup2: '²', sup3: '³',
  frac12: '½', frac14: '¼', frac34: '¾', micro: 'µ', alpha: 'α', beta: 'β', gamma: 'γ',
  delta: 'δ', pi: 'π', sigma: 'σ', mu: 'μ', lambda: 'λ', theta: 'θ', omega: 'ω',
  rarr: '→', larr: '←', harr: '↔', eacute: 'é', egrave: 'è', aacute: 'á', oacute: 'ó',
  uacute: 'ú', iacute: 'í', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß'
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

function stripBlocks(html: string, tags: string[]): string {
  let out = html;
  for (const tag of tags) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), ' ');
  }
  return out;
}

function innerOf(html: string, tag: string): string[] {
  const results: string[] = [];
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi');
  for (const match of html.matchAll(re)) results.push(match[1]!);
  return results;
}

function metaContent(html: string, key: string): string | null {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (name === key) {
      const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
      if (content) return decodeEntities(content).trim();
    }
  }
  return null;
}

function htmlToText(fragment: string): string {
  return decodeEntities(
    fragment
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<h[1-6]\b[^>]*>/gi, '\n\n')
      .replace(/<\/(p|div|section|article|h[1-6]|li|tr|blockquote|pre|figure|figcaption|dd|dt|table|ul|ol)>/gi, '\n')
      .replace(/<(td|th)\b[^>]*>/gi, ' \t')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ExtractedArticle {
  title: string;
  text: string;
}

/**
 * Readable text from an HTML page: drops scripts, navigation and other page
 * chrome, prefers the <article> or <main> region, and keeps paragraph breaks.
 */
export function extractArticle(html: string, fallbackTitle: string): ExtractedArticle {
  const title =
    metaContent(html, 'og:title') ??
    decodeEntities(innerOf(html, 'title')[0] ?? '').replace(/\s+/g, ' ').trim() ??
    '';
  let cleaned = html.replace(/<!--[\s\S]*?-->/g, ' ');
  cleaned = stripBlocks(cleaned, [
    'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'head', 'canvas', 'select', 'button'
  ]);
  const withoutChrome = stripBlocks(cleaned, ['nav', 'header', 'footer', 'aside', 'form', 'dialog']);

  const candidates = [...innerOf(withoutChrome, 'article'), ...innerOf(withoutChrome, 'main')]
    .map((fragment) => htmlToText(fragment))
    .sort((a, b) => b.length - a.length);
  const body = innerOf(withoutChrome, 'body')[0] ?? withoutChrome;
  const best =
    candidates[0] && candidates[0].length >= MIN_TEXT_CHARS ? candidates[0] : htmlToText(body);

  return { title: (title || fallbackTitle).slice(0, 200), text: best.slice(0, MAX_TEXT_CHARS) };
}

export function pageToArticle(page: FetchedPage): ExtractedArticle {
  const host = new URL(page.url).hostname.replace(/^www\./, '');
  if (page.contentType.includes('application/pdf')) {
    throw new WebFetchError('That link is a PDF. Download it and add it with the PDF option.', 422);
  }
  if (page.contentType.startsWith('text/plain')) {
    return { title: host, text: page.body.trim().slice(0, MAX_TEXT_CHARS) };
  }
  if (!page.contentType.includes('html') && page.contentType !== '') {
    throw new WebFetchError('That link is not a web page this app can read.', 422);
  }
  return extractArticle(page.body, host);
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/** POST /api/notebooks/:id/sources/web — imports the readable text of a page. */
export async function webSourceCreate(
  db: Client,
  req: Request,
  idRaw: string,
  fetchPage: PageFetcher = fetchPublicPage
): Promise<NextResponse> {
  try {
    const user = await requireUser(db, req);
    const notebookId = Number(idRaw);
    const notebook = Number.isInteger(notebookId) ? await ownNotebook(db, user.id, notebookId) : null;
    if (!notebook) {
      return NextResponse.json({ error: 'unknown notebook' }, { status: 404 });
    }
    const limited = await rateLimitResponse(db, `ingest:${user.id}`, INGEST_LIMIT);
    if (limited) return limited;

    let parsed: unknown;
    try {
      parsed = await req.json();
    } catch {
      return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 });
    }
    const raw = (parsed as { url?: unknown } | null)?.url;
    if (typeof raw !== 'string' || raw.length > 2048) {
      return NextResponse.json({ error: 'a web address is required' }, { status: 400 });
    }

    const url = parsePublicUrl(raw);
    const article = pageToArticle(await fetchPage(url));
    if (article.text.length < MIN_TEXT_CHARS) {
      throw new WebFetchError(
        'Could not find readable text on that page. It may need JavaScript or a login — paste the text instead.',
        422
      );
    }
    const host = url.hostname.replace(/^www\./, '');
    const result = await ingestTextSource(db, {
      notebookId,
      userId: user.id,
      title: article.title,
      text: article.text,
      url: url.toString(),
      kind: 'text'
    });
    await db.execute({
      sql: 'UPDATE sources SET meta = ? WHERE id = ?',
      args: [`${host} · ${result.chunks} chunks`, result.id]
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof WebFetchError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const code = (error as { code?: string }).code;
    if (code === 'LIMIT_REACHED') {
      return NextResponse.json({ error: (error as Error).message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
