import { afterEach, describe, expect, it, vi } from "vitest";
import { revealSettingsAnchor } from "./settingsReveal";

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("revealSettingsAnchor", () => {
  it("opens the folds around the section and highlights it", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <details id="outer"><summary>More</summary>
        <details id="inner"><summary>Details</summary>
          <h3 data-settings-anchor="agents.connection">Connection details</h3>
        </details>
      </details>`;
    const heading = document.querySelector<HTMLElement>("h3")!;
    heading.scrollIntoView = vi.fn();
    const stop = revealSettingsAnchor("agents.connection");
    vi.advanceTimersByTime(60);
    expect(document.querySelector<HTMLDetailsElement>("#outer")!.open).toBe(true);
    expect(document.querySelector<HTMLDetailsElement>("#inner")!.open).toBe(true);
    expect(heading.scrollIntoView).toHaveBeenCalled();
    expect(heading.hasAttribute("data-settings-highlight")).toBe(true);
    stop();
  });
});
