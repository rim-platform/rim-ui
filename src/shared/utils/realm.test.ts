import { afterEach, describe, expect, it } from "vitest";

import { otherWindow, removeOtherWindows } from "../../test/otherWindow";
import {
  isElement,
  isHTMLElement,
  isIframe,
  isInput,
  isNode,
  isSelect,
  isTextArea,
  windowOf,
} from "./realm";

describe("the DOM guards on another window's nodes", () => {
  afterEach(removeOtherWindows);

  it("know elements that instanceof does not", () => {
    const doc = otherWindow().document;
    const button = doc.createElement("button");
    expect(button instanceof HTMLElement).toBe(false);
    expect(isHTMLElement(button)).toBe(true);
    expect(isElement(button)).toBe(true);
    expect(isNode(button)).toBe(true);
  });

  it("tell nodes, elements and HTML elements apart", () => {
    const doc = otherWindow().document;
    const text = doc.createTextNode("a");
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    expect([isNode(text), isElement(text), isHTMLElement(text)]).toEqual([true, false, false]);
    expect([isNode(svg), isElement(svg), isHTMLElement(svg)]).toEqual([true, true, false]);
    expect([isNode(doc), isElement(doc)]).toEqual([true, false]);
  });

  it("tell form fields and frames by their tag", () => {
    const doc = otherWindow().document;
    const make = (tag: string) => doc.createElement(tag);
    const guards = [isInput, isTextArea, isSelect, isIframe];
    const answers = (tag: string) => guards.map((guard) => guard(make(tag)));
    expect(answers("input")).toEqual([true, false, false, false]);
    expect(answers("textarea")).toEqual([false, true, false, false]);
    expect(answers("select")).toEqual([false, false, true, false]);
    expect(answers("iframe")).toEqual([false, false, false, true]);
    expect(answers("div")).toEqual([false, false, false, false]);
  });

  it("refuse what is no node", () => {
    for (const value of [null, undefined, "div", 1, {}, window, { nodeType: "1" }]) {
      expect(isNode(value)).toBe(false);
      expect(isHTMLElement(value)).toBe(false);
    }
  });
});

describe("windowOf", () => {
  afterEach(removeOtherWindows);

  it("is the window a node is shown in", () => {
    const other = otherWindow();
    expect(windowOf(other.document.createElement("p"))).toBe(other);
    expect(windowOf(other.document)).toBe(other);
  });

  it("is the main window for its own nodes and for a document shown nowhere", () => {
    expect(windowOf(document.createElement("p"))).toBe(window);
    expect(windowOf(document)).toBe(window);
    expect(windowOf(document.implementation.createHTMLDocument().body)).toBe(window);
  });
});
