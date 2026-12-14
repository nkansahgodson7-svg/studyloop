// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applySchema, makeLocalDb } from '@/lib/db';
import { createNotebook } from '../notebooks';
import { createSession, createUser } from '../repo';
import {
  decodeEntities,
  extractArticle,
  fetchPublicPage,
  isBlockedAddress,
  pageToArticle,
  parsePublicUrl,
  webSourceCreate,
  type PageFetcher
} from './web';

const PARAGRAPH =
  'Photosynthesis converts light energy into chemical energy stored in glucose. '.repeat(6);

const ARTICLE_HTML = `<!doctype html><html><head>
  <title>Fallback title</title>
  <meta property="og:title" content="Photosynthesis &amp; You">
  <style>.x{color:red}</style><script>alert('hi')</script>
</head><body>
  <nav>Home · About · Login</nav>
  <header>Site header</header>
  <article>
    <h1>Photosynthesis</h1>
    <p>${PARAGRAPH}</p>
    <ul><li>Light reactions</li><li>Calvin cycle</li></ul>
    <p>Energy &rarr; sugar &#8211; done.</p>
  </article>
  <aside>Related links</aside>
  <footer>© 2026</footer>
</body></html>`;

describe('address checks', () => {
  it('blocks private, loopback, link-local and metadata addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.9', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it('rejects non-public or unusual URLs before fetching', () => {
    for (const bad of ['ftp://example.com', 'http://localhost/x', 'http://127.0.0.1/', 'http://[::1]/', 'http://user:pw@example.com', 'http://example.com:8080/', 'not a url', 'http://printer.local/']) {
      expect(() => parsePublicUrl(bad), bad).toThrow();
    }
    expect(parsePublicUrl('https://en.wikipedia.org/wiki/Photosynthesis').hostname).toBe('en.wikipedia.org');
  });

  it('rejects IPv4 addresses embedded in IPv6 literals', () => {
    // The URL parser rewrites [::ffff:127.0.0.1] to [::ffff:7f00:1].
    for (const bad of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/', 'http://[::127.0.0.1]/', 'http://[2002:7f00:1::]/']) {
      expect(() => parsePublicUrl(bad), bad).toThrow();
    }
    expect(parsePublicUrl('http://93.184.216.34/').hostname).toBe('93.184.216.34');
  });

  it('refuses hosts that resolve to private addresses at connect time', async () => {
    // fetchPublicPage is called directly, skipping parsePublicUrl, so these
    // are refused by the request itself: `localhost` by the DNS guard at
    // connect time, the IP literal by the direct check.
    await expect(fetchPublicPage(new URL('http://localhost/'))).rejects.toThrow(/public internet/);
    await expect(fetchPublicPage(new URL('http://127.0.0.1/'))).rejects.toThrow(/public internet/);
  });
});

describe('article extraction', () => {
  it('keeps the article text and drops page chrome', () => {
    const article = extractArticle(ARTICLE_HTML, 'example.com');
    expect(article.title).toBe('Photosynthesis & You');
    expect(article.text).toContain('Photosynthesis converts light energy');
    expect(article.text).toContain('• Light reactions');
    expect(article.text).toContain('Energy → sugar – done.');
    for (const chrome of ['alert', 'Site header', 'Related links', 'Login', 'color:red']) {
      expect(article.text).not.toContain(chrome);
    }
  });

  it('decodes entities', () => {
    expect(decodeEntities('a &lt; b &amp;&amp; c &#x3B1; &#946; &unknown;')).toBe('a < b && c α β &unknown;');
  });

  it('rejects PDFs and non-text content, accepts plain text', () => {
    expect(() => pageToArticle({ url: 'https://x.org/a.pdf', contentType: 'application/pdf', body: '' })).toThrow(/PDF/);
    expect(() => pageToArticle({ url: 'https://x.org/a.zip', contentType: 'application/zip', body: '' })).toThrow();
    expect(pageToArticle({ url: 'https://www.x.org/a.txt', contentType: 'text/plain', body: ' hi ' })).toEqual({
      title: 'x.org',
      text: 'hi'
    });
  });
});

describe('web source route', () => {
  let db: Client;
  let token: string;
  let notebookId: number;

  beforeAll(async () => {
    db = makeLocalDb(join(await mkdtemp(join(tmpdir(), 'studyloop-web-')), 'web.db'));
    await applySchema(db);
    const user = await createUser(db, { email: 'web@x.local', passwordHash: 'x', role: 'user' });
    token = await createSession(db, user.id);
    notebookId = (await createNotebook(db, user.id, 'Web')).id;
  });

  afterAll(async () => {
    await db.close();
  });

  const post = (body: unknown, fetcher: PageFetcher) =>
    webSourceCreate(
      db,
      new Request(`http://x/api/notebooks/${notebookId}/sources/web`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `sl_session=${token}` },
        body: JSON.stringify(body)
      }),
      String(notebookId),
      fetcher
    );

  it('stores the page as a text source with its URL', async () => {
    const res = await post({ url: 'https://www.example.org/photo' }, async (url) => ({
      url: url.toString(),
      contentType: 'text/html; charset=utf-8',
      body: ARTICLE_HTML
    }));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: number };
    const row = await db.execute({ sql: 'SELECT kind, title, url, meta, text FROM sources WHERE id = ?', args: [id] });
    expect(row.rows[0]).toMatchObject({
      kind: 'text',
      title: 'Photosynthesis & You',
      url: 'https://www.example.org/photo'
    });
    expect(String(row.rows[0]!['meta'])).toMatch(/^example\.org · \d+ chunks$/);
  });

  it('explains pages without readable text', async () => {
    const res = await post({ url: 'https://example.org/app' }, async (url) => ({
      url: url.toString(),
      contentType: 'text/html',
      body: '<html><body><div id="root"></div></body></html>'
    }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/readable text/);
  });

  it('rejects private addresses without fetching', async () => {
    let fetched = false;
    const res = await post({ url: 'http://169.254.169.254/latest/meta-data' }, async () => {
      fetched = true;
      throw new Error('should not fetch');
    });
    expect(res.status).toBe(400);
    expect(fetched).toBe(false);
  });
});
