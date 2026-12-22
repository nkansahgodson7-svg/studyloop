import { act } from "@testing-library/react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkeletonSwap } from "./SkeletonSwap";

function mount(element: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  flushSync(() => root.render(element));
  return {
    container,
    rerender(next: React.ReactNode) {
      flushSync(() => root.render(next));
    },
    unmount() {
      flushSync(() => root.unmount());
      container.remove();
    }
  };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("SkeletonSwap", () => {
  it("starts the crossfade before the first paint after loading finishes", () => {
    vi.useFakeTimers();
    const view = mount(
      <SkeletonSwap loading skeleton={<span>skeleton</span>}>
        <span>content</span>
      </SkeletonSwap>
    );

    expect(view.container.querySelector(".skeleton-swap__skeleton")).not.toBeNull();
    expect(view.container.querySelector(".skeleton-swap__content")).toBeNull();

    // flushSync commits and lets layout effects run, but does not paint or run
    // passive effects: the first frame must already have the crossfade classes.
    view.rerender(
      <SkeletonSwap loading={false} skeleton={<span>skeleton</span>}>
        <span>content</span>
      </SkeletonSwap>
    );

    const skeleton = view.container.querySelector(".skeleton-swap__skeleton");
    const content = view.container.querySelector(".skeleton-swap__content");
    expect(skeleton?.classList.contains("is-leaving")).toBe(true);
    expect(content?.classList.contains("is-entering")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(view.container.querySelector(".skeleton-swap__skeleton")).toBeNull();
    expect(
      view.container.querySelector(".skeleton-swap__content")?.classList.contains("is-entering")
    ).toBe(false);

    view.unmount();
  });
});
