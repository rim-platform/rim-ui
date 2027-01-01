import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);

import { useToastStore } from "../../../shared/toast/useToastStore";
import { activeWindowId, appWindows } from "../../../shared/utils/appWindows";
import {
  asked,
  destroyWindow,
  fakeWindowModule,
  labels,
  requestClose,
} from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  goToWindow,
  onlySmallWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { useSmallWindowsStore } from "../state/useSmallWindowsStore";
import {
  CANNOT_OPEN_WINDOW,
  closeAllSmallWindows,
  closeSmallWindow,
  focusSmallWindow,
  openSmallWindow,
  smallWindowOf,
} from "./smallWindows";

const ONE = { kind: "agent-session", key: "one" } as const;
const TWO = { kind: "agent-session", key: "two" } as const;
const CHAT = { kind: "chat", workspaceId: "ws-1", conversationId: "one" } as const;

const closed = () => asked.filter((entry) => entry.endsWith(" destroy"));
const openIds = () => appWindows().map(({ id }) => id);

describe("small windows", () => {
  let open: ReturnType<typeof allowSmallWindows>;

  beforeEach(() => {
    open = allowSmallWindows();
  });

  afterEach(() => {
    resetSmallWindows();
    useToastStore.setState({ toasts: [] });
    document.head.querySelectorAll("style, link").forEach((style) => style.remove());
    document.documentElement.removeAttribute("lang");
    vi.restoreAllMocks();
  });

  it("opens one with a label the desktop app takes, and keeps what it shows", () => {
    expect(openSmallWindow(ONE)).toBe(true);
    const { id, content, win, root } = onlySmallWindow();
    expect(id).toMatch(/^small-\d{1,9}$/u);
    expect(open).toHaveBeenCalledWith(`about:blank#${id}`, "_blank", "width=480,height=640");
    expect(content).toEqual(ONE);
    expect(root.ownerDocument).toBe(win.document);
    expect(root.isConnected).toBe(true);
    expect(openIds()).toEqual([null, id]);
    expect(smallWindowOf(ONE)?.id).toBe(id);
    expect(smallWindowOf(TWO)).toBeUndefined();
  });

  it("looks like the main page, also when its stylesheets change", async () => {
    document.documentElement.lang = "en";
    document.body.style.overflow = "hidden";
    document.head.insertAdjacentHTML(
      "beforeend",
      '<link rel="stylesheet" href="/app.css"><style>.a { color: red }</style>',
    );
    openSmallWindow(ONE);
    const doc = onlySmallWindow().win.document;
    const styles = () => [...doc.head.querySelectorAll("link, style")];
    expect(doc.documentElement.lang).toBe("en");
    expect(doc.body.style.overflow).toBe("");
    expect(styles()).toHaveLength(2);
    expect(styles()[0].getAttribute("href")).toBe(new URL("/app.css", location.href).href);
    expect(styles()[1]).toHaveTextContent(".a { color: red }");

    const added = document.createElement("style");
    document.head.append(added);
    await vi.waitFor(() => expect(styles()).toHaveLength(3));
    added.remove();
    await vi.waitFor(() => expect(styles()).toHaveLength(2));
    document.body.style.overflow = "";
  });

  it("brings the open one forward when asked for the same again", async () => {
    openSmallWindow(ONE);
    const { id } = await openedSmallWindow();
    expect(openSmallWindow(ONE)).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(asked).toEqual([`${id} unminimize`, `${id} show`, `${id} setFocus`]),
    );
    openSmallWindow(TWO);
    expect(useSmallWindowsStore.getState().windows).toHaveLength(2);
  });

  it("tells a chat apart by its workspace and its id, and from a session", () => {
    openSmallWindow(CHAT);
    expect(smallWindowOf({ ...CHAT })).toBeDefined();
    expect(smallWindowOf({ ...CHAT, workspaceId: "ws-2" })).toBeUndefined();
    expect(smallWindowOf({ ...CHAT, conversationId: "two" })).toBeUndefined();
    expect(smallWindowOf(ONE)).toBeUndefined();
  });

  it("asks the desktop app for a size", () => {
    openSmallWindow(ONE, { size: { width: 700, height: 800 } });
    const { id } = onlySmallWindow();
    expect(open).toHaveBeenCalledWith(
      `about:blank#${id}:700x800`,
      "_blank",
      "width=700,height=800",
    );
  });

  it("takes no focus when asked not to, for a new window and for an open one", async () => {
    expect(openSmallWindow(ONE, { focus: false })).toBe(true);
    const { id } = onlySmallWindow();
    expect(open.mock.calls[0][0]).toBe(`about:blank#${id}:unfocused`);
    expect(openSmallWindow(ONE, { focus: false })).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked).toEqual([]);
  });

  it("says nothing when one that was to take no focus is refused", () => {
    open.mockReturnValue(null);
    expect(openSmallWindow(ONE, { focus: false })).toBe(false);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it.each([
    ["the desktop app refuses it", () => null],
    [
      "opening throws",
      () => {
        throw new Error("no");
      },
    ],
  ])("says so when %s", (_name, answer) => {
    open.mockImplementation(answer);
    expect(openSmallWindow(ONE)).toBe(false);
    expect(useSmallWindowsStore.getState().windows).toEqual([]);
    expect(openIds()).toEqual([null]);
    expect(useToastStore.getState().toasts.map((item) => item.title)).toEqual([CANNOT_OPEN_WINDOW]);
  });

  it("closes one through the desktop app", async () => {
    openSmallWindow(ONE);
    openSmallWindow(TWO);
    const { id, win } = useSmallWindowsStore.getState().windows[0];
    goToWindow(win);
    closeSmallWindow(id);
    expect(smallWindowOf(ONE)).toBeUndefined();
    expect(smallWindowOf(TWO)).toBeDefined();
    expect(activeWindowId()).toBeNull();
    await vi.waitFor(() => expect(closed()).toEqual([`${id} destroy`]));
  });

  it("closes them all", async () => {
    openSmallWindow(ONE);
    openSmallWindow(TWO);
    closeAllSmallWindows();
    expect(openIds()).toEqual([null]);
    await vi.waitFor(() => expect(closed()).toHaveLength(2));
  });

  it("drops what it showed before the window goes when the person closes it", async () => {
    openSmallWindow(ONE);
    const { id } = onlySmallWindow();
    requestClose(id);
    expect(smallWindowOf(ONE)).toBeUndefined();
    expect(labels).toContain(id);
    await vi.waitFor(() => expect(labels).not.toContain(id));
    expect(closed()).toEqual([`${id} destroy`]);
  });

  it("forgets one that went without asking, which can then open again", () => {
    openSmallWindow(ONE);
    const { id } = onlySmallWindow();
    destroyWindow(id);
    expect(smallWindowOf(ONE)).toBeUndefined();
    openSmallWindow(ONE);
    expect(onlySmallWindow().id).not.toBe(id);
  });

  it("closes one whose page went away", async () => {
    openSmallWindow(ONE);
    const { id, win } = onlySmallWindow();
    win.dispatchEvent(new Event("pagehide"));
    expect(openIds()).toEqual([null]);
    await vi.waitFor(() => expect(closed()).toEqual([`${id} destroy`]));
  });

  it("forgets one that turns out to be gone when brought forward", async () => {
    openSmallWindow(ONE);
    const { id } = onlySmallWindow();
    vi.spyOn(fakeWindowModule.Window, "getByLabel").mockResolvedValue(null);
    focusSmallWindow(id);
    await vi.waitFor(() => expect(smallWindowOf(ONE)).toBeUndefined());
  });
});
