import { unzipSync, strFromU8 } from 'fflate';

export const MAX_DOCX_BYTES = 40 * 1024 * 1024;

export interface ExtractedDocx {
  text: string;
  /** Pages split on explicit page breaks; one entry when the document has none. */
  pages: string[];
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/**
 * Text of a Word body part, one line per paragraph. Tables become one line
 * per row with cells separated by " | ". Explicit page breaks start a new page.
 */
export function documentXmlToPages(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw Object.assign(new Error('not a readable Word document'), { code: 'BAD_DOCX' });
  }
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body) return [''];

  const pages: string[][] = [[]];
  const current = () => pages[pages.length - 1]!;

  function paragraphText(p: Element): string {
    let line = '';
    const walk = (node: Element) => {
      for (const child of Array.from(node.children)) {
        if (child.namespaceURI !== W_NS) {
          walk(child);
          continue;
        }
        switch (child.localName) {
          case 't':
            line += child.textContent ?? '';
            break;
          case 'tab':
            line += '\t';
            break;
          case 'br':
          case 'cr':
            if (child.getAttributeNS(W_NS, 'type') === 'page') {
              if (line.trim()) current().push(line.trim());
              line = '';
              pages.push([]);
            } else {
              line += '\n';
            }
            break;
          case 'delText':
          case 'instrText':
            break;
          default:
            walk(child);
        }
      }
    };
    walk(p);
    return line;
  }

  function visit(node: Element) {
    for (const child of Array.from(node.children)) {
      if (child.namespaceURI === W_NS && child.localName === 'p') {
        const line = paragraphText(child).trim();
        if (line) current().push(line);
      } else if (child.namespaceURI === W_NS && child.localName === 'tbl') {
        for (const row of Array.from(child.getElementsByTagNameNS(W_NS, 'tr'))) {
          const cells = Array.from(row.getElementsByTagNameNS(W_NS, 'tc')).map((cell) =>
            Array.from(cell.getElementsByTagNameNS(W_NS, 'p'))
              .map((p) => paragraphText(p).trim())
              .filter(Boolean)
              .join(' ')
          );
          if (cells.some(Boolean)) current().push(cells.join(' | '));
        }
      } else {
        visit(child);
      }
    }
  }

  visit(body);
  const result = pages.map((lines) => lines.join('\n'));
  // Drop a trailing empty page left by a final page break.
  while (result.length > 1 && result[result.length - 1]!.trim() === '') result.pop();
  return result;
}

export async function extractDocxText(data: ArrayBuffer): Promise<ExtractedDocx> {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(new Uint8Array(data), {
      filter: (file) => file.name === 'word/document.xml'
    });
  } catch {
    throw Object.assign(new Error('not a readable Word document'), { code: 'BAD_DOCX' });
  }
  const part = zip['word/document.xml'];
  if (!part) {
    throw Object.assign(new Error('not a Word document'), { code: 'BAD_DOCX' });
  }
  const pages = documentXmlToPages(strFromU8(part));
  return { text: pages.join('\n\n'), pages };
}
