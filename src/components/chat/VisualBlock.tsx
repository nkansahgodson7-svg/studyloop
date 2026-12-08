"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

// Theme tokens the model is told it can use; copied from the live page so visuals follow the app theme.
const TOKENS = [
  "--paper", "--surface", "--surface-2", "--ink", "--ink-2", "--muted", "--line", "--line-strong",
  "--brand", "--brand-soft", "--accent", "--accent-soft", "--butter", "--sage", "--sky", "--rose", "--lilac"
];

// No network at all: model code can draw and script, never fetch, load or exfiltrate.
const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

const REPORTER = `(function(){
  function post(m){ parent.postMessage(m, "*"); }
  window.addEventListener("error", function(e){ post({ type: "viz-error", message: String(e.message || "error") }); });
  function size(){ post({ type: "viz-height", h: Math.ceil(document.body.getBoundingClientRect().height) }); }
  // Runs in <head>, before <body> exists.
  document.addEventListener("DOMContentLoaded", function(){
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(document.body);
  });
  window.addEventListener("load", size);
})();`;

export function buildSrcDoc(html: string, vars: string, font: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{${vars}}
html,body{margin:0;background:transparent;color:var(--ink);font:15px/1.5 ${font};}
body{padding:4px 2px;overflow:hidden}
*{box-sizing:border-box}
svg,canvas,img{max-width:100%}
button,input,select{font:inherit}
</style>
<script>${REPORTER}</script></head><body>${html}</body></html>`;
}

function themeVars(): { vars: string; font: string } {
  if (typeof window === "undefined") return { vars: "", font: "system-ui, sans-serif" };
  const root = getComputedStyle(document.documentElement);
  const vars = TOKENS.map((name) => {
    const value = root.getPropertyValue(name).trim();
    return value ? `${name}:${value};` : "";
  }).join("");
  const font = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
  return { vars, font: font.replace(/[<>"]/g, "") };
}

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 900;

/**
 * Renders a model-written HTML/SVG/JS visual in a sandboxed iframe.
 * `allow-scripts` without `allow-same-origin` gives it an opaque origin:
 * no cookies, no access to the app's DOM or API. Never add allow-same-origin.
 */
export default function VisualBlock({ html, fallback }: { html: string; fallback: ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const srcDoc = useMemo(() => {
    const { vars, font } = themeVars();
    return buildSrcDoc(html, vars, font);
  }, [html]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as { type?: unknown; h?: unknown } | null;
      if (data?.type === "viz-height" && typeof data.h === "number" && Number.isFinite(data.h)) {
        setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, data.h)));
      } else if (data?.type === "viz-error") {
        setFailed(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <figure className="viz">
      <iframe
        ref={frame}
        className="viz__frame"
        title="Interactive visual"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        style={{ height }}
        loading="lazy"
      />
      {failed ? (
        <figcaption className="viz__error">
          Part of this visual failed to run.{" "}
          <button type="button" className="viz__toggle" onClick={() => setShowCode((v) => !v)}>
            {showCode ? "Hide code" : "Show code"}
          </button>
        </figcaption>
      ) : null}
      {showCode ? fallback : null}
    </figure>
  );
}
