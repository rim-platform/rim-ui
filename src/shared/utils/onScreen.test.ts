import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isUncovered } from "./onScreen";

/** The element in front at the point asked for; jsdom lays nothing out. */
const elementFromPoint = vi.fn<(x: number, y: number) => Element | null>();
let list: HTMLElement;
let row: HTMLElement;
let panel: HTMLElement;

beforeEach(() => {
  document.elementFromPoint = elementFromPoint;
  elementFromPoint.mockReset();
  list = document.body.appendChild(document.createElement("div"));
  row = list.appendChild(document.createElement("div"));
  panel = document.body.appendChild(document.createElement("div"));
  vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 50, 400, 200));
});

afterEach(() => {
  document.body.replaceChildren();
  delete (document as Partial<Document>).elementFromPoint;
});

describe("isUncovered", () => {
  it("is true when the element, or something in it, is in front", () => {
    elementFromPoint.mockReturnValue(row);
    expect(isUncovered(list)).toBe(true);
    expect(elementFromPoint).toHaveBeenCalledWith(200, 150);
    elementFromPoint.mockReturnValue(list);
    expect(isUncovered(list)).toBe(true);
  });

  it("is false under a panel, around it, or outside the window", () => {
    for (const front of [panel, document.body, null]) {
      elementFromPoint.mockReturnValue(front);
      expect(isUncovered(list)).toBe(false);
    }
  });

  it("asks the window the element is in", () => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    const own = frame.contentDocument!;
    const far = own.body.appendChild(own.createElement("div"));
    vi.spyOn(far, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
    own.elementFromPoint = () => far;
    elementFromPoint.mockReturnValue(panel);
    expect(isUncovered(far)).toBe(true);
    expect(elementFromPoint).not.toHaveBeenCalled();
  });

  it("is false for no element and for one that takes no space", () => {
    elementFromPoint.mockReturnValue(list);
    expect(isUncovered(null)).toBe(false);
    for (const rect of [new DOMRect(0, 0, 0, 0), new DOMRect(0, 0, 400, 0)]) {
      vi.spyOn(list, "getBoundingClientRect").mockReturnValue(rect);
      expect(isUncovered(list)).toBe(false);
    }
  });
});
