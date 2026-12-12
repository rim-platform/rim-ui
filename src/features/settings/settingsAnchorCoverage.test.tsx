import { describe, it, expect } from "vitest";
import { ROWS } from "./__fixtures__/settingsTabRenders";

/**
 * Headings that Settings search does not need to find, by tab and heading text, each with the
 * reason.
 */
const NOT_SEARCHED: Record<string, string> = {};

/**
 * Tabs, or states of a tab, that the shared renders do not show, each with the reason. Their
 * headings are not checked here.
 */
const UNRENDERED: Record<string, string> = {
  history:
    "the history archive needs the desktop's key store and file access, which the shared mocks do not stand in for",
  "instance moderation, as an operator":
    "the shared render is a non-operator and sees only the operators-only notice; the sections an operator sees carry no anchors yet",
};

describe("settings anchor coverage", () => {
  for (const row of ROWS) {
    it(`every section heading of ${row.tab} is searchable`, async () => {
      const container = await row.render();
      const headings = Array.from(container.querySelectorAll("h2, h3, h4"));
      const unmarked = headings
        .filter((heading, index) => index > 0 || heading.tagName !== "H2")
        .filter((heading) => !heading.hasAttribute("data-settings-anchor"))
        .map((heading) => (heading.textContent ?? "").trim())
        .filter((text) => !(`${row.tab}: ${text}` in NOT_SEARCHED));
      expect(unmarked, `${row.tab}: headings without data-settings-anchor`).toEqual([]);
    });
  }

  it("names a reason for every entry it leaves out", () => {
    for (const [key, reason] of [...Object.entries(NOT_SEARCHED), ...Object.entries(UNRENDERED)]) {
      expect(reason.length, key).toBeGreaterThan(10);
    }
  });
});
