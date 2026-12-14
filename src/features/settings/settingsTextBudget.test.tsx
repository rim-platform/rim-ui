import { describe, it, expect } from "vitest";
import { ROWS } from "./__fixtures__/settingsTabRenders";

/** Marks a container of the person's own data rows, which the budget does not count. */
const DATA = '[data-text-budget="data"]';

/**
 * The text of a rendered tab as a person sees it before opening anything: every `<details>`
 * keeps its `<summary>` and loses the rest, and lists of the person's own data are left out.
 *
 * @param container - The element holding the rendered tab.
 * @returns The text with whitespace collapsed.
 */
function visibleText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  for (const data of Array.from(clone.querySelectorAll(DATA))) data.remove();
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

  it("skips marked data lists and nothing that explains", () => {
    document.body.innerHTML = `
      <div id="tab"><h3>Title</h3><p>Note</p>
        <div data-text-budget="data"><p>row one</p><p>row two</p></div></div>`;
    expect(visibleText(document.getElementById("tab")!)).toBe("TitleNote");
    document.body.innerHTML = "";
  });

  it("marks only containers of rows, never a heading, an anchor or a note", async () => {
    let marked = 0;
    for (const row of ROWS.filter((r) => /^(keyboard|notifications)/.test(r.tab))) {
      const container = await row.render();
      for (const data of Array.from(container.querySelectorAll(DATA))) {
        marked += 1;
        expect(
          data.querySelector("h1, h2, h3, h4, [data-settings-anchor], details"),
          row.tab,
        ).toBeNull();
        expect(data.closest("h1, h2, h3, h4, p, summary"), row.tab).toBeNull();
        expect(data.childElementCount, row.tab).toBeGreaterThan(0);
      }
    }
    expect(marked).toBeGreaterThan(0);
  }, 120_000);
});
