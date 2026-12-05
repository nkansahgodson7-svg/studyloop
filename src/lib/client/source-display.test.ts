import { describe, expect, it } from 'vitest';
import { sourceDisplay, sourceMetaDisplay } from './source-display';

describe('sourceMetaDisplay', () => {
  it('drops the internal chunk count', () => {
    expect(sourceMetaDisplay('24 pages · 5 chunks')).toBe('24 pages');
    expect(sourceMetaDisplay('9 min · 1 chunk')).toBe('9 min');
    expect(sourceMetaDisplay('12 slides · 3 chunks')).toBe('12 slides');
  });

  it('returns nothing when only chunks are known', () => {
    expect(sourceMetaDisplay('2 chunks')).toBe('');
    expect(sourceMetaDisplay('')).toBe('');
    expect(sourceMetaDisplay(null)).toBe('');
  });
});

describe('sourceDisplay', () => {
  it('gives PDF, PowerPoint and Word their own glyphs', () => {
    const glyphs = [
      sourceDisplay({ kind: 'pdf', title: 'a.pdf', url: null }).glyph,
      sourceDisplay({ kind: 'ppt', title: 'a.pptx', url: null }).glyph,
      sourceDisplay({ kind: 'text', title: 'a.docx', url: null }).glyph
    ];
    expect(new Set(glyphs).size).toBe(3);
  });
});
