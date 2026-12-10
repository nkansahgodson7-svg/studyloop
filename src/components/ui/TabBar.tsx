"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { rootPath, tabVisibleFor } from "@/lib/navigation";
import { optimisticLinkClick, usePendingNavTarget } from "@/lib/client/optimistic-nav";

const TABS: Array<{ label: string; href: string }> = [
  { label: "Today", href: "/" },
  { label: "Review", href: "/review" },
  { label: "Library", href: "/library" },
  { label: "Profile", href: "/profile" }
];
export function TabBar() {
  const pathname = usePathname();
  const pendingTarget = usePendingNavTarget();
  // The clicked destination wins until it renders, so the tab highlights on
  // press rather than after a slow route commit.
  const shownPath = pendingTarget ?? pathname;
  const path = rootPath(shownPath);
  const visible = tabVisibleFor(shownPath);
  const activeIndex = TABS.findIndex((tab) => tab.href === path);

  return (
    <nav
      className={`tabbar ${visible ? "is-visible" : ""}${activeIndex >= 0 ? " has-active" : ""}`}
      aria-label="Primary"
      style={{ "--tab": Math.max(activeIndex, 0) } as React.CSSProperties}
    >
      {TABS.map((tab) => {
        const active = path === tab.href;
        const busy = active && pendingTarget !== null;
        return (
          <Link
            key={tab.href}
            className={`tabbar__item ${active ? "is-active" : ""}${busy ? " is-pending" : ""}`}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            aria-busy={busy || undefined}
            onClick={optimisticLinkClick(tab.href)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {tab.href === "/" && <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />}
              {tab.href === "/review" && (
                <>
                  <rect x="3.5" y="6.5" width="12" height="15" rx="2.5" />
                  <path d="M8.5 3.5h9A2.5 2.5 0 0 1 20 6v11" />
                </>
              )}
              {tab.href === "/library" && (
                <>
                  <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z" />
                  <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" />
                </>
              )}
              {tab.href === "/profile" && (
                <>
                  <circle cx="12" cy="8.5" r="3.5" />
                  <path d="M5 20a7 7 0 0 1 14 0" />
                </>
              )}
            </svg>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
