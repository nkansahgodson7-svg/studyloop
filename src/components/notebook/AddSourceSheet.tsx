"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SheetFrame, useSheet } from "@/components/ui/Sheet";
import { Icon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { meCache } from "@/lib/client/cache";
import { useUploadThing } from "@/lib/client/uploadthing";

type Kind = "pdf" | "ppt" | "docx" | "web" | "text" | "youtube";

const KINDS: Array<{ kind: Kind; title: string; sub: string; glyph: string; tone: string }> = [
  { kind: "pdf", title: "PDF", sub: "Lecture slides, textbook chapters", glyph: "file", tone: "tone-butter" },
  { kind: "ppt", title: "PowerPoint", sub: "Slides (.ppt, .pptx)", glyph: "slides", tone: "tone-rose" },
  { kind: "docx", title: "Word document", sub: "Notes and handouts (.docx)", glyph: "doc", tone: "tone-sky" },
  { kind: "web", title: "Web page", sub: "An article or reference page", glyph: "globe", tone: "tone-lilac" },
  { kind: "text", title: "Paste text", sub: "Notes, summaries, transcripts", glyph: "text", tone: "tone-sage" },
  { kind: "youtube", title: "YouTube", sub: "Transcript from a lecture link", glyph: "play", tone: "tone-sky" }
];

export default function AddSourceSheetContent({
  notebookId,
  notebookTitle,
  onSuccess
}: {
  notebookId: number;
  notebookTitle: string;
  onSuccess: () => void;
}) {
  const { back } = useSheet();
  const { startUpload } = useUploadThing("sourceFile");
  const { toast } = useToast();
  const abortRef = useRef<AbortController | null>(null);
  // Needed to know whether slide images are enabled (see slideImagesLost).
  useEffect(() => {
    void meCache.load().catch(() => undefined);
  }, []);
  // Closing or replacing the sheet must stop extraction/uploads/fetches.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);
  const [kind, setKind] = useState<Kind>("pdf");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  async function submit(data: FormData) {
    if (busy) return;
    setError(null);
    const controller = abortRef.current ?? new AbortController();
    abortRef.current = controller;

    let init: RequestInit;
    let pptUpload = false;
    let slideImagesLost = false;
    if (kind === "web") {
      const url = ((data.get("webUrl") ?? "") as string).trim();
      if (!url) {
        setError("Paste a link to the page first.");
        return;
      }
      init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url })
      };
    } else if (kind === "docx") {
      const fileInput = document.querySelector<HTMLInputElement>("#docxFile");
      const file = fileInput?.files?.[0];
      if (!file) {
        setError("Choose a Word document first.");
        return;
      }
      if (!file.name.toLowerCase().endsWith(".docx")) {
        setError("Choose a .docx file. For older .doc files, save as .docx in Word first.");
        return;
      }
      setBusy(true);
      try {
        const { extractDocxText, MAX_DOCX_BYTES } = await import("@/lib/docx/extract");
        if (file.size > MAX_DOCX_BYTES) {
          setBusy(false);
          setError("Word document too large (max 40 MB).");
          return;
        }
        const { pages } = await extractDocxText(await file.arrayBuffer());
        if (controller.signal.aborted) return;
        if (pages.every((page) => page.trim().length === 0)) {
          setBusy(false);
          setError("That document has no text to add.");
          return;
        }
        init = {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: file.name, pages, kind: "text" })
        };
      } catch {
        setBusy(false);
        setError("Could not read that Word document.");
        return;
      }
    } else if (kind === "youtube") {
      const url = ((data.get("url") ?? "") as string).trim();
      init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url })
      };
    } else if (kind === "pdf") {
      const fileInput = document.querySelector<HTMLInputElement>("#pdfFile");
      const file = fileInput?.files?.[0];
      if (!file) {
        setError("Choose a PDF first.");
        return;
      }
      setBusy(true);
      try {
        const { extractPdfText } = await import("@/lib/pdf/extract");
        const { pages, pageCount } = await extractPdfText(await file.arrayBuffer());
        if (controller.signal.aborted) return;
        init = {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: file.name, pages, kind: "pdf", pageCount })
        };
      } catch {
        setBusy(false);
        setError("Could not read that PDF.");
        return;
      }
    } else if (kind === "ppt") {
      const fileInput = document.querySelector<HTMLInputElement>("#pptFile");
      const file = fileInput?.files?.[0];
      if (!file) {
        setError("Choose a PowerPoint file first.");
        return;
      }
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pptx')) {
        setBusy(true);
        try {
          const { extractPptxText, MAX_PPTX_BYTES } = await import("@/lib/ppt/extract");
          if (file.size > MAX_PPTX_BYTES) {
            setBusy(false);
            setError("PowerPoint file too large (max 40 MB).");
            return;
          }
          const { pages, pageCount } = await extractPptxText(await file.arrayBuffer());
          if (controller.signal.aborted) return;
          // Keep the original deck for rendered slide previews. Without storage
          // configured the source still works from the extracted text.
          let fileKey: string | undefined;
          try {
            const uploaded = await startUpload([file]);
            // UploadThing has no abort hook; stop before the final request.
            if (controller.signal.aborted) return;
            fileKey = uploaded?.[0]?.key;
          } catch (uploadError) {
            // Not fatal, but log it: a silent failure here once hid a CSP
            // block that disabled slide previews in production.
            console.warn("Original deck upload failed; using text thumbnails.", uploadError);
            fileKey = undefined;
          }
          // Only worth mentioning when slide images are switched on for this app.
          slideImagesLost = !fileKey && meCache.get()?.slideImages === true;
          init = {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: file.name, pages, kind: "ppt", pageCount, fileKey })
          };
        } catch {
          setBusy(false);
          setError("Could not read that PowerPoint file.");
          return;
        }
      } else if (lower.endsWith('.ppt')) {
        // Legacy binary format is parsed server-side (file upload).
        const formData = new FormData();
        formData.append('file', file);
        init = { method: 'POST', body: formData };
        pptUpload = true;
      } else {
        setError("Choose a .ppt or .pptx file.");
        return;
      }
    } else {
      const text = ((data.get("text") ?? "") as string).trim();
      if (text.length < 20) {
        setError("Paste at least a paragraph (20+ characters).");
        return;
      }
      init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: ((data.get("title") ?? "") as string).trim() || undefined, text })
      };
    }

    setBusy(true);
    try {
      const url =
        kind === "youtube"
          ? `/api/notebooks/${notebookId}/sources/youtube`
          : kind === "web"
            ? `/api/notebooks/${notebookId}/sources/web`
          : pptUpload
            ? `/api/notebooks/${notebookId}/sources/ppt`
            : `/api/notebooks/${notebookId}/sources`;
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? `Could not add source (${res.status})`);
        return;
      }
      onSuccess();
      if (slideImagesLost) {
        toast("PowerPoint added. Slide images couldn't be saved, so previews will show text.");
      }
    } catch {
      if (controller.signal.aborted) return;
      setError("Network error — try again");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const processing: ReactNode = busy ? (
    <div className="processing">
      <div className="processing__row">
        <span className="spinner" />{" "}
        {kind === "pdf"
          ? "Extracting pages and indexing"
          : kind === "ppt"
            ? "Extracting slides and indexing"
            : kind === "youtube"
              ? "Fetching transcript"
              : kind === "web"
                ? "Reading the page"
                : kind === "docx"
                  ? "Extracting text and indexing"
                  : "Chunking and indexing"}
      </div>
      <div className="processing__row">
        <Icon name="check" size={15} /> Chunks will be searchable from Chat
      </div>
    </div>
  ) : null;

  const fields: Record<Kind, ReactNode> = {
    pdf: (
      <>
        <div className="field">
          <span className="label">PDF file</span>
          <label className="file-picker" htmlFor="pdfFile">
            <span className="file-picker__icon">
              <Icon name="file" size={20} />
            </span>
            <span className="file-picker__main">
              <span className="file-picker__title">{fileName ?? "Choose a PDF"}</span>
              <span className="file-picker__sub">
                {fileName ? "Tap to replace" : "Up to 100 pages · 40 MB"}
              </span>
            </span>
            <span className="file-picker__action">{fileName ? "Change" : "Browse"}</span>
            <input
              className="sr-only"
              id="pdfFile"
              name="file"
              type="file"
              accept="application/pdf,.pdf"
              aria-label="PDF file"
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
            />
          </label>
        </div>
      </>
    ),
    ppt: (
      <>
        <div className="field">
          <span className="label">PowerPoint file</span>
          <label className="file-picker" htmlFor="pptFile">
            <span className="file-picker__icon">
              <Icon name="file" size={20} />
            </span>
            <span className="file-picker__main">
              <span className="file-picker__title">{fileName ?? "Choose a PowerPoint"}</span>
              <span className="file-picker__sub">
                {fileName ? "Tap to replace" : "Up to 100 slides · 40 MB (.pptx) / 4 MB (.ppt)"}
              </span>
            </span>
            <span className="file-picker__action">{fileName ? "Change" : "Browse"}</span>
            <input
              className="sr-only"
              id="pptFile"
              name="file"
              type="file"
              accept="application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,.ppt,.pptx"
              aria-label="PowerPoint file"
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
            />
          </label>
        </div>
      </>
    ),
    docx: (
      <>
        <div className="field">
          <span className="label">Word document</span>
          <label className="file-picker" htmlFor="docxFile">
            <span className="file-picker__icon">
              <Icon name="file" size={20} />
            </span>
            <span className="file-picker__main">
              <span className="file-picker__title">{fileName ?? "Choose a Word document"}</span>
              <span className="file-picker__sub">{fileName ? "Tap to replace" : ".docx · up to 40 MB"}</span>
            </span>
            <span className="file-picker__action">{fileName ? "Change" : "Browse"}</span>
            <input
              className="sr-only"
              id="docxFile"
              name="file"
              type="file"
              accept="application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx"
              aria-label="Word document"
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
            />
          </label>
        </div>
      </>
    ),
    web: (
      <>
        <div className="field">
          <label className="label" htmlFor="webUrl">
            Page link
          </label>
          <input
            className="input"
            id="webUrl"
            name="webUrl"
            type="url"
            inputMode="url"
            placeholder="https://en.wikipedia.org/wiki/…"
            required
          />
        </div>
        <p className="hint">
          The page&apos;s main text is saved as a source. Pages behind a login or that need JavaScript may not work — paste
          their text instead.
        </p>
      </>
    ),
    text: (
      <>
        <div className="field">
          <label className="label" htmlFor="srcTitle">
            Title
          </label>
          <input className="input" id="srcTitle" name="title" type="text" maxLength={120} placeholder="Lecture notes" />
        </div>
        <div className="field">
          <label className="label" htmlFor="srcText">
            Paste text
          </label>
          <textarea className="textarea" id="srcText" name="text" placeholder="Paste any study material here" required />
        </div>
      </>
    ),
    youtube: (
      <>
        <div className="field">
          <label className="label" htmlFor="ytUrl">
            YouTube URL
          </label>
          <input className="input" id="ytUrl" name="url" type="url" placeholder="https://www.youtube.com/watch?v=…" required />
        </div>
        <p className="hint">The transcript is fetched server-side, then split into searchable chunks.</p>
      </>
    )
  };

  return (
    <SheetFrame
      title="Add a source"
      sub={notebookTitle}
      formId="addSourceForm"
      onSubmit={(data) => void submit(data)}
      body={
        <>
          <div className="kind-list">
            {KINDS.map((meta) => (
              <button
                key={meta.kind}
                className={`kind ${kind === meta.kind ? "is-selected" : ""}`}
                type="button"
                aria-pressed={kind === meta.kind}
                onClick={() => {
                  setKind(meta.kind);
                  setError(null);
                  setFileName(null);
                }}
              >
                <span className={`kind__tile ${meta.tone}`}>
                  <Icon name={meta.glyph} size={19} />
                </span>
                <span className="grow">
                  <span className="kind__title" style={{ display: "block" }}>
                    {meta.title}
                  </span>
                  <span className="kind__sub" style={{ display: "block" }}>
                    {meta.sub}
                  </span>
                </span>
                {kind === meta.kind ? <Icon name="check" size={18} /> : null}
              </button>
            ))}
          </div>
          <div className="stack--8" style={{ marginTop: 4 }}>
            {fields[kind]}
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {processing}
        </>
      }
      foot={
        <>
          <button
            className="btn btn--primary btn--block"
            type="submit"
            form="addSourceForm"
            disabled={busy || ((kind === "pdf" || kind === "ppt" || kind === "docx") && !fileName)}
            aria-busy={busy}
          >
            {busy ? (
              <>
                <span className="spinner" /> Working…
              </>
            ) : kind === "ppt" ? (
              "Add PowerPoint"
            ) : kind === "pdf" ? (
              "Add PDF"
            ) : kind === "docx" ? (
              "Add document"
            ) : kind === "web" ? (
              "Add web page"
            ) : kind === "youtube" ? (
              "Add transcript"
            ) : (
              "Save source"
            )}
          </button>
          <button className="btn btn--ghost btn--sm btn--block" type="button" onClick={back}>
            Cancel
          </button>
        </>
      }
    />
  );
}
