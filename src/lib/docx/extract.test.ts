import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { documentXmlToPages, extractDocxText } from './extract';

const doc = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;

const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe('Word document extraction', () => {
  it('reads paragraphs, runs, tabs and line breaks', () => {
    const xml = doc(
      `${p('Chapter 1')}<w:p><w:r><w:t>Cells</w:t></w:r><w:r><w:t xml:space="preserve"> are small</w:t></w:r><w:r><w:tab/><w:t>units</w:t><w:br/><w:t>Next line</w:t></w:r></w:p>`
    );
    expect(documentXmlToPages(xml)).toEqual(['Chapter 1\nCells are small\tunits\nNext line']);
  });

  it('flattens tables and splits on page breaks', () => {
    const xml = doc(
      `${p('Intro')}<w:tbl><w:tr><w:tc>${p('Term')}</w:tc><w:tc>${p('Meaning')}</w:tc></w:tr><w:tr><w:tc>${p('ATP')}</w:tc><w:tc>${p('Energy')}</w:tc></w:tr></w:tbl><w:p><w:r><w:br w:type="page"/></w:r></w:p>${p('Page two')}`
    );
    expect(documentXmlToPages(xml)).toEqual(['Intro\nTerm | Meaning\nATP | Energy', 'Page two']);
  });

  it('skips deleted text from tracked changes', () => {
    const xml = doc(`<w:p><w:r><w:t>Kept</w:t></w:r><w:del><w:r><w:delText>Gone</w:delText></w:r></w:del></w:p>`);
    expect(documentXmlToPages(xml)).toEqual(['Kept']);
  });

  it('unzips a .docx file', async () => {
    const zipped = zipSync({ 'word/document.xml': strToU8(doc(p('Hello Word'))), '[Content_Types].xml': strToU8('<x/>') });
    const result = await extractDocxText(zipped.buffer.slice(0) as ArrayBuffer);
    expect(result.pages).toEqual(['Hello Word']);
  });

  it('rejects files that are not Word documents', async () => {
    await expect(extractDocxText(new TextEncoder().encode('nope').buffer as ArrayBuffer)).rejects.toMatchObject({ code: 'BAD_DOCX' });
    const other = zipSync({ 'ppt/slides/slide1.xml': strToU8('<x/>') });
    await expect(extractDocxText(other.buffer as ArrayBuffer)).rejects.toMatchObject({ code: 'BAD_DOCX' });
  });
});
