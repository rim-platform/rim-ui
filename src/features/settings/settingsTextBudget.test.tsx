import { describe, it, expect } from "vitest";
import { ROWS } from "./__fixtures__/settingsTabRenders";

/**
 * The text of a rendered tab as a person sees it before opening anything: every `<details>`
 * keeps its `<summary>` and loses the rest.
 *
 * @param container - The element holding the rendered tab.
 * @returns The text with whitespace collapsed.
 */
function visibleText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  for (const details of Array.from(clone.querySelectorAll("details"))) {
    for (const child of Array.from(details.children)) {
      if (child.tagName !== "SUMMARY") child.remove();
    }
  }
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("settings text budget", () => {
  for (const row of ROWS) {
    it(`${row.tab} shows at most ${row.budget} characters before anything is opened`, async () => {
      const container = await row.render();
      const text = visibleText(container);
      expect(text.length).toBeLessThanOrEqual(row.budget);
    });
  }
});
