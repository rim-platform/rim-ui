import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useShellStore } from "../state/useShellStore";
import { focusPageSoon } from "./focusPage";

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
/** Lets the mutation observer run. */
const mutations = () => new Promise((resolve) => setTimeout(resolve, 0));

function mainPanel(): HTMLElement {
  const panel = document.createElement("div");
  panel.setAttribute("data-panel", "mainSurface");
  panel.tabIndex = -1;
  document.body.append(panel);
  return panel;
}

function composer(): HTMLTextAreaElement {
  const input = document.createElement("textarea");
  input.setAttribute("data-composer-input", "true");
  return input;
}

describe("focusing the page after a switch", () => {
  beforeEach(() => {
    useShellStore.getState().reset();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    useShellStore.getState().reset();
    vi.useRealTimers();
  });

  it("focuses the composer that is there", async () => {
    mainPanel();
    const input = composer();
    document.body.append(input);
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(input);
  });

  it("focuses a composer that appears later, after the main panel", async () => {
    const panel = mainPanel();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(panel);
    const input = composer();
    input.disabled = true;
    panel.append(input);
    await mutations();
    expect(document.activeElement).toBe(panel);
    input.disabled = false;
    await mutations();
    expect(document.activeElement).toBe(input);
  });

  it("takes focus from a button outside the page", async () => {
    const panel = mainPanel();
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(panel);
    const input = composer();
    panel.append(input);
    await mutations();
    expect(document.activeElement).toBe(input);

    button.focus();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(input);
  });

  it("focuses a session's prompt field, not a permission request or a button outside", async () => {
    useShellStore.getState().setMainSurface({ kind: "agent-session", key: "s1" });
    const panel = mainPanel();
    const allow = document.createElement("button");
    const prompt = document.createElement("textarea");
    prompt.setAttribute("data-session-composer", "true");
    panel.append(allow, prompt);
    allow.focus();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(prompt);

    const outside = document.createElement("button");
    document.body.append(outside);
    prompt.disabled = true;
    outside.focus();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(panel);
  });

  it("leaves focus that is in a page without a composer", async () => {
    useShellStore.getState().setMainSurface({ kind: "settings" });
    const field = document.createElement("input");
    mainPanel().append(field);
    field.focus();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(field);
  });

  it("stops waiting once the person moves focus", async () => {
    const panel = mainPanel();
    const other = document.createElement("button");
    document.body.append(other);
    focusPageSoon();
    await frame();
    other.focus();
    other.blur();
    panel.append(composer());
    await mutations();
    expect(document.activeElement).toBe(document.body);
  });

  it("stops waiting when the page changes", async () => {
    const panel = mainPanel();
    focusPageSoon();
    await frame();
    useShellStore.getState().setSelectedConversationId("other");
    panel.append(composer());
    await mutations();
    expect(document.activeElement).toBe(panel);
  });

  it("focuses the main panel of a page without a composer", async () => {
    useShellStore.getState().setMainSurface({ kind: "home" });
    const panel = mainPanel();
    focusPageSoon();
    await frame();
    expect(document.activeElement).toBe(panel);
    panel.append(composer());
    await mutations();
    expect(document.activeElement).toBe(panel);
  });
});
