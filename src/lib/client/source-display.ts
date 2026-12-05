import type { NotebookSource } from "./notebook-data";

export interface SourceDisplay {
  label: string;
  glyph: string;
  tone: string;
}

/**
 * How a source is presented. Web pages and Word documents are stored as
 * `text` sources (so the database needs no new kinds): a web page keeps its
 * URL, and a Word document keeps its .docx file name as the title.
 */
export function sourceDisplay(source: Pick<NotebookSource, "kind" | "title" | "url">): SourceDisplay {
  switch (source.kind) {
    case "pdf":
      return { label: "PDF", glyph: "file", tone: "tone-butter" };
    case "ppt":
      return { label: "PowerPoint", glyph: "slides", tone: "tone-rose" };
    case "youtube":
      return { label: "YouTube", glyph: "play", tone: "tone-sky" };
    default:
      if (source.url) return { label: "Web page", glyph: "globe", tone: "tone-lilac" };
      if (/\.docx$/i.test(source.title)) return { label: "Word", glyph: "doc", tone: "tone-sky" };
      return { label: "Note", glyph: "text", tone: "tone-sage" };
  }
}

/**
 * The stored meta line ("24 pages · 5 chunks") is written for the server. The
 * chunk count is an internal detail of how sources are split for search, so
 * only the parts a student recognises (pages, slides, minutes) are shown.
 */
export function sourceMetaDisplay(meta: string | null | undefined): string {
  if (!meta) return "";
  return meta
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part && !/^\d+\s+chunks?$/i.test(part))
    .join(" · ");
}
