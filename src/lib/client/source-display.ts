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
      return { label: "PowerPoint", glyph: "file", tone: "tone-butter" };
    case "youtube":
      return { label: "YouTube", glyph: "play", tone: "tone-sky" };
    default:
      if (source.url) return { label: "Web page", glyph: "globe", tone: "tone-lilac" };
      if (/\.docx$/i.test(source.title)) return { label: "Word", glyph: "file", tone: "tone-rose" };
      return { label: "Note", glyph: "text", tone: "tone-sage" };
  }
}
