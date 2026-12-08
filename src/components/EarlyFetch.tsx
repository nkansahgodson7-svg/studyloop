/**
 * Starts same-origin GET requests while the HTML is still parsing, so a page's
 * data loads in parallel with its JavaScript instead of after hydration.
 * getJson() picks the response up (src/lib/client/api.ts). The inline script
 * only runs on a full page load; on client-side navigation React never executes
 * it, so cached screens don't trigger duplicate requests.
 */
export function EarlyFetch({ urls }: { urls: string[] }) {
  const safe = urls.filter((url) => /^\/api\/[\w/-]+$/.test(url));
  if (safe.length === 0) return null;
  const script =
    "(function(){var s=window.__slEarly=window.__slEarly||{};" +
    safe
      .map((url) => `s[${JSON.stringify(url)}]=fetch(${JSON.stringify(url)},{headers:{accept:"application/json"}});s[${JSON.stringify(url)}].catch(function(){});`)
      .join("") +
    "})();";
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
