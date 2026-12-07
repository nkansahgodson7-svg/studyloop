"use client";

import { lazy, memo, Suspense, useEffect, useState, type ReactNode } from "react";
import "katex/dist/katex.min.css";
import { Icon } from "@/components/ui/icons";
import { loadKatex, renderTex } from "@/lib/client/katex";

// Loaded on demand: only answers that contain an interactive visual need the registry and motion.
const GenUiBlock = lazy(() => import("@/components/genui/GenUiBlock"));

type Block =
  | { type: "p"; text: string }
  | { type: "h"; level: number; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; start: number; items: string[] }
  | { type: "code"; lang: string; code: string; closed: boolean }
  | { type: "math"; tex: string }
  | { type: "table"; align: Align[]; head: string[]; rows: string[][] };

type Align = "left" | "center" | "right" | null;

/** The model sometimes repeats its control line mid-answer; never show it. */
function stripControlMarkers(text: string): string {
  return text
    .replace(/\[\s*\[\s*grounding\s*:[^\]]*\]\s*\]/gi, "")
    .replace(/\[\s*\[\s*used\s*:[^\]]*\]\s*\]/gi, "")
    .replace(/\[\s*\[\s*(?:quiz|artifact|chat)\b[^\]]*\]\s*\]/gi, "");
}

function MathSpan({ tex, display }: { tex: string; display: boolean }) {
  const html = renderTex(tex, display);
  const [ready, setReady] = useState(html !== null);

  useEffect(() => {
    if (ready) return;
    let live = true;
    void loadKatex().then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, [ready]);

  const className = display ? "md-math md-math--display" : "md-math";
  if (html === null) {
    // KaTeX is still loading; show the formula source rather than nothing.
    return <span className={className}>{tex}</span>;
  }
  return (
    <span
      className={className}
      // KaTeX escapes its input and runs with `trust: false`, so this cannot
      // inject markup from model output.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// Code and maths are atomic: they are lifted out before emphasis is parsed,
// so `*`/`_` inside TeX are left alone and emphasis can wrap a formula.
const ATOM_RE =
  /(`[^`\n]+`|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\$(?!\s)[^$\n]*?[^\s$]\$)/g;
const EMPHASIS_RE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_)/g;
// Private-use characters mark where an atom was lifted out.
const ATOM_MARK_RE = /(\d+)/g;

function renderAtom(atom: string, key: string): ReactNode {
  if (atom.startsWith("`")) {
    return <code key={key}>{atom.slice(1, -1)}</code>;
  }
  if (atom.startsWith("\\(")) {
    return <MathSpan key={key} tex={atom.slice(2, -2)} display={false} />;
  }
  if (atom.startsWith("\\[") || atom.startsWith("$$")) {
    return <MathSpan key={key} tex={atom.slice(2, -2)} display />;
  }
  return <MathSpan key={key} tex={atom.slice(1, -1)} display={false} />;
}

function restoreAtoms(text: string, atoms: string[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  ATOM_MARK_RE.lastIndex = 0;
  while ((match = ATOM_MARK_RE.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const key = `${keyPrefix}-a${match.index}`;
    const atom = renderAtom(atoms[Number(match[1])] ?? "", key);
    last = match.index + match[0].length;
    // Punctuation right after a formula must not wrap onto a line of its own.
    const punct = /^[.,;:!?)\]]+/.exec(text.slice(last))?.[0];
    if (punct) {
      out.push(
        <span key={`${key}-p`} className="md-nowrap">
          {atom}
          {punct}
        </span>
      );
      last += punct.length;
      ATOM_MARK_RE.lastIndex = last;
    } else {
      out.push(atom);
    }
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function emphasis(text: string, atoms: string[], keyPrefix: string): ReactNode[] {
  return text.split(EMPHASIS_RE).map((part, index) => {
    if (part.length === 0) return null;
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{emphasis(part.slice(2, -2), atoms, `${key}-b`)}</strong>;
    }
    if (
      ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) &&
      part.length > 2
    ) {
      return <em key={key}>{emphasis(part.slice(1, -1), atoms, `${key}-i`)}</em>;
    }
    return <span key={key}>{restoreAtoms(part, atoms, key)}</span>;
  });
}

export function inline(text: string, keyPrefix: string): ReactNode[] {
  const atoms: string[] = [];
  const masked = text.replace(ATOM_RE, (atom) => {
    atoms.push(atom);
    return `${atoms.length - 1}`;
  });
  return emphasis(masked, atoms, keyPrefix);
}

const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)+\|?\s*$/;

function splitRow(row: string): string[] {
  const text = row.trim();
  const cells: string[] = [];
  let current = "";
  let closing = "";

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    const next = text[i + 1];

    if (closing) {
      // Inside maths, a pipe belongs to the expression (e.g. `\|v\|`).
      if (char === "\\" && (next === closing || next === "\\")) {
        current += char + next;
        if (next === closing) closing = "";
        i += 1;
      } else if (char === closing) {
        current += char;
        closing = "";
      } else {
        current += char;
      }
      continue;
    }

    if (char === "\\" && (next === "(" || next === "[")) {
      closing = next === "(" ? ")" : "]";
      current += char + next;
      i += 1;
      continue;
    }
    if (char === "$") {
      closing = "$";
      current += char;
      continue;
    }
    if (char === "\\" && next === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());

  if (cells.length > 1 && cells[0] === "" && text.startsWith("|")) cells.shift();
  if (cells.length > 1 && cells[cells.length - 1] === "" && text.endsWith("|")) cells.pop();
  return cells;
}

function parseAlign(cell: string): Align {
  const trimmed = cell.trim();
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function parse(text: string): Block[] {
  const lines = stripControlMarkers(text).replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    const fence = /^```([\w-]*)\s*$/.exec(trimmed);
    if (fence) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test((lines[index] ?? "").trim())) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      const closed = index < lines.length;
      index += 1; // closing fence (or end of a still-streaming block)
      blocks.push({ type: "code", lang: fence[1] ?? "", code: code.join("\n"), closed });
      continue;
    }

    // Display maths: \[ ... \] or $$ ... $$, possibly spanning lines.
    if (trimmed.startsWith("\\[") || trimmed.startsWith("$$")) {
      const open = trimmed.startsWith("\\[") ? "\\[" : "$$";
      const close = open === "\\[" ? "\\]" : "$$";
      const collected: string[] = [];
      let rest = trimmed.slice(open.length);
      let closed = false;
      for (;;) {
        const end = rest.indexOf(close);
        if (end >= 0) {
          collected.push(rest.slice(0, end));
          rest = rest.slice(end + close.length);
          closed = true;
          break;
        }
        collected.push(rest);
        index += 1;
        if (index >= lines.length) break;
        rest = lines[index] ?? "";
      }
      index += 1;
      blocks.push({ type: "math", tex: collected.join("\n").trim() });
      if (!closed && rest.trim().length > 0) {
        blocks.push({ type: "p", text: rest.trim() });
      }
      continue;
    }

    // A pipe table needs a header row followed by an alignment/divider row.
    if (
      line.includes("|") &&
      index + 1 < lines.length &&
      TABLE_SEPARATOR.test(lines[index + 1] ?? "") &&
      splitRow(line).length > 1
    ) {
      const head = splitRow(line);
      const align = splitRow(lines[index + 1] ?? "").map(parseAlign);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length) {
        const row = lines[index] ?? "";
        if (row.trim().length === 0 || !row.includes("|")) break;
        rows.push(splitRow(row));
        index += 1;
      }
      blocks.push({ type: "table", align, head, rows });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: "h", level: heading[1]!.length, text: heading[2]!.trim() });
      index += 1;
      continue;
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      const items: string[] = [];
      while (index < lines.length) {
        const item = /^\s*[-*+]\s+(.*)$/.exec(lines[index] ?? "");
        if (!item) break;
        items.push(item[1]!);
        index += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      const items: string[] = [];
      const start = Number(ordered[1]) || 1;
      while (index < lines.length) {
        const item = /^\s*\d+[.)]\s+(.*)$/.exec(lines[index] ?? "");
        if (!item) break;
        items.push(item[1]!);
        index += 1;
      }
      blocks.push({ type: "ol", start, items });
      continue;
    }

    if (trimmed.length === 0) {
      index += 1;
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const next = lines[index] ?? "";
      if (
        next.trim().length === 0 ||
        next.trim().startsWith("```") ||
        next.trim().startsWith("\\[") ||
        next.trim().startsWith("$$") ||
        /^#{1,6}\s+/.test(next) ||
        /^\s*[-*+]\s+/.test(next) ||
        /^\s*\d+[.)]\s+/.test(next) ||
        (next.includes("|") &&
          index + 1 < lines.length &&
          TABLE_SEPARATOR.test(lines[index + 1] ?? ""))
      ) {
        break;
      }
      paragraph.push(next);
      index += 1;
    }
    blocks.push({ type: "p", text: paragraph.join("\n") });
  }

  return blocks;
}

function VisualPending() {
  return (
    <div className="g-pending" role="status">
      <span className="g-pending__bar" />
      <span className="g-pending__bar" />
      <span className="g-pending__label">Building visual…</span>
    </div>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-code">
      <div className="md-code__head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="md-code__copy"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(code)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              })
              .catch(() => undefined);
          }}
        >
          <Icon name={copied ? "check" : "copy"} size={13} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders the Markdown subset we allow in answers: paragraphs, emphasis,
 * lists, headings, tables, inline code, fenced code and LaTeX maths. Nothing is
 * injected as HTML except KaTeX's own escaped output, so model output cannot
 * introduce markup.
 *
 * Memoised on `text`: a streaming answer re-renders the whole thread on every
 * delta, and re-parsing unchanged earlier answers is what makes that janky.
 */
const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = parse(text);
  return (
    <div className="md">
      {blocks.map((block, index) => {
        if (block.type === "code" && block.lang === "ui") {
          // Half-streamed JSON is not a spec yet: wait for the closing fence.
          const ready = block.closed || !streaming;
          return (
            <Suspense key={index} fallback={<VisualPending />}>
              {ready ? <GenUiBlock source={block.code} /> : <VisualPending />}
            </Suspense>
          );
        }
        if (block.type === "code") {
          return <CodeBlock key={index} lang={block.lang} code={block.code} />;
        }
        if (block.type === "math") {
          return (
            <div key={index} className="md-math-block">
              <MathSpan tex={block.tex} display />
            </div>
          );
        }
        if (block.type === "table") {
          return (
            <div key={index} className="md-table-wrap">
              <table>
                <thead>
                  <tr>
                    {block.head.map((cell, cellIndex) => (
                      <th
                        key={cellIndex}
                        style={block.align[cellIndex] ? { textAlign: block.align[cellIndex]! } : undefined}
                      >
                        {inline(cell, `th${index}-${cellIndex}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {block.head.map((_, cellIndex) => (
                        <td
                          key={cellIndex}
                          style={
                            block.align[cellIndex]
                              ? { textAlign: block.align[cellIndex]! }
                              : undefined
                          }
                        >
                          {inline(row[cellIndex] ?? "", `td${index}-${rowIndex}-${cellIndex}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === "h") {
          return <p key={index} className="md-h">{inline(block.text, `h${index}`)}</p>;
        }
        if (block.type === "ul") {
          return (
            <ul key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inline(item, `ul${index}-${itemIndex}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={index} start={block.start !== 1 ? block.start : undefined}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inline(item, `ol${index}-${itemIndex}`)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={index}>
            {block.text.split("\n").map((line, lineIndex) => (
              <span key={lineIndex}>
                {lineIndex > 0 ? <br /> : null}
                {inline(line, `p${index}-${lineIndex}`)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
});

export default Markdown;
