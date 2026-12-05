"use client";

import { useEffect, useState } from "react";

/** sessionStorage key: set once the splash has played in this window. */
export const SPLASH_SEEN_KEY = "sl_splash_seen";

/**
 * Runs before first paint (inlined in <head>). A new app window or tab plays
 * the opening animation once; reloads and in-app navigation in the same
 * window skip it. The `sl-splash-skip` class hides the splash instantly via
 * CSS, so a skipped splash never flashes.
 */
export const SPLASH_BOOT_SCRIPT = `(function(){try{var d=document.documentElement;if(sessionStorage.getItem('${SPLASH_SEEN_KEY}')){d.classList.add('sl-splash-skip');}else{sessionStorage.setItem('${SPLASH_SEEN_KEY}','1');}var s=window.matchMedia&&(matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches||navigator.standalone);if(s){d.classList.add('sl-standalone');}}catch(e){}})();`;

// Total length of the CSS timeline in globals.css (.splash animations).
const SPLASH_MS = 1900;
const SPLASH_REDUCED_MS = 700;

/**
 * Opening animation: the brand mark scales in, its ring draws itself into a
 * loop, the wordmark rises, then the whole layer lifts away to reveal the app.
 * Server-rendered so it covers the first frame (before hydration); this
 * component only removes it from the DOM once the animation is over.
 */
export function SplashScreen() {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (document.documentElement.classList.contains("sl-splash-skip")) {
      setGone(true);
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setGone(true), reduced ? SPLASH_REDUCED_MS : SPLASH_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (gone) return null;

  return (
    <div className="splash" aria-hidden="true">
      <div className="splash-glow" />
      <div className="splash-stage">
        <svg className="splash-mark" viewBox="0 0 96 96" role="presentation">
          <rect className="splash-tile" x="4" y="4" width="88" height="88" rx="24" />
          <circle className="splash-ring-track" cx="48" cy="48" r="21" />
          <circle className="splash-ring" cx="48" cy="48" r="21" pathLength="100" />
          <circle className="splash-dot" cx="48" cy="27" r="4" />
        </svg>
        <div className="splash-word">
          Study<span>Loop</span>
        </div>
        <div className="splash-tagline">Capture · understand · recall · repeat</div>
      </div>
    </div>
  );
}
