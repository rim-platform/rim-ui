import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);

import { lockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage, writeSealedItem } from "../../../core/accountVault/sealedStorage";
import { TEST_VAULT_ACCOUNT, unlockTestVault } from "../../../test/accountVault";
import { destroyWindow, requestClose } from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  onlySmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { closeAllSmallWindows, closeSmallWindow, openSmallWindow } from "../runtime/smallWindows";
import { CHAT_WINDOWS, useChatWindowsStore, willReopen } from "./useChatWindowsStore";
import { useSmallWindowsStore } from "./useSmallWindowsStore";

/** Whether a chat's window is about to open again. */
function waits(workspaceId: string, conversationId: string): boolean {
  return willReopen(useChatWindowsStore.getState().waiting, { workspaceId, conversationId });
}

const chat = (conversationId: string, workspaceId = "ws-1") => ({ workspaceId, conversationId });
const entry = (conversationId: string, width = 480, height = 640) => ({
  ...chat(conversationId),
  width,
  height,
});
const open = (conversationId: string) => openSmallWindow({ kind: "chat", ...chat(conversationId) });
const listed = () => useChatWindowsStore.getState().chats;

/** Resizes the inside of a window. */
function resize(win: Window, width: number, height: number) {
  Object.defineProperty(win, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(win, "innerHeight", { value: height, configurable: true });
  win.dispatchEvent(new Event("resize"));
}

/** The list as another start of the app reads it. */
async function afterRestart() {
  await flushSealedStorage();
  await unlockTestVault();
  return listed();
}

describe("the chats in windows of their own", () => {
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    await unlockTestVault();
    allowSmallWindows();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetSmallWindows();
    lockVault();
    vi.restoreAllMocks();
  });

  it("are listed in the order they opened, and agent sessions are not", async () => {
    open("one");
    openSmallWindow({ kind: "agent-session", key: "one" });
    open("two");
    open("one");
    expect(listed()).toEqual([entry("one"), entry("two")]);
    expect(await afterRestart()).toEqual([entry("one"), entry("two")]);
  });

  it.each([
    ["the person closes its window", (id: string) => requestClose(id)],
    ["the chat is lost", (id: string) => closeSmallWindow(id)],
  ])("leave the list when %s", async (_name, close) => {
    open("one");
    close(onlySmallWindow().id);
    expect(listed()).toEqual([]);
    expect(await afterRestart()).toEqual([]);
  });

  it("stay listed when the app closes their windows", async () => {
    open("one");
    open("two");
    closeAllSmallWindows();
    expect(useSmallWindowsStore.getState().windows).toEqual([]);
    expect(await afterRestart()).toEqual([entry("one"), entry("two")]);
  });

  it("stay listed when a window goes without being closed, as on quitting", () => {
    open("one");
    destroyWindow(onlySmallWindow().id);
    expect(listed()).toEqual([entry("one")]);
  });

  it.each([
    ["first locks", [lockVault, closeAllSmallWindows]],
    ["first closes the windows", [closeAllSmallWindows, lockVault]],
  ])("stay listed when the app %s on locking", async (_name, steps) => {
    open("one");
    await flushSealedStorage();
    for (const step of steps) step();
    expect(listed()).toEqual([]);
    expect(await afterRestart()).toEqual([entry("one")]);
  });

  it("are another list for another account", async () => {
    open("one");
    await flushSealedStorage();
    await unlockTestVault({ ...TEST_VAULT_ACCOUNT, principalId: "rimp1_other" });
    expect(listed()).toEqual([]);
    expect(await afterRestart()).toEqual([entry("one")]);
  });

  it("keep the size their window had for half a second", () => {
    vi.useFakeTimers();
    open("one");
    const { win } = onlySmallWindow();
    resize(win, 700, 800);
    vi.advanceTimersByTime(499);
    resize(win, 710, 810);
    vi.advanceTimersByTime(499);
    expect(listed()).toEqual([entry("one")]);
    vi.advanceTimersByTime(1);
    expect(listed()).toEqual([entry("one", 710, 810)]);
    resize(win, 0, 0);
    vi.advanceTimersByTime(500);
    expect(listed()).toEqual([entry("one", 710, 810)]);
  });

  it("keep the size a system gives the window instead of the one asked for", () => {
    vi.useFakeTimers();
    open("one");
    const { win } = onlySmallWindow();
    Object.defineProperty(win, "innerWidth", { value: 900, configurable: true });
    Object.defineProperty(win, "innerHeight", { value: 1000, configurable: true });
    vi.advanceTimersByTime(500);
    expect(listed()).toEqual([entry("one", 900, 1000)]);
  });

  it("do not come back for a size that settles after the window closed", () => {
    vi.useFakeTimers();
    open("one");
    const { id, win } = onlySmallWindow();
    resize(win, 700, 800);
    closeSmallWindow(id);
    vi.advanceTimersByTime(500);
    expect(listed()).toEqual([]);
  });

  it("are replaced in their place when a window goes on with another chat", () => {
    open("one");
    open("two");
    const goOn = (from: string, to: string) =>
      useSmallWindowsStore.setState(({ windows }) => ({
        windows: windows.map((item) =>
          item.content.kind === "chat" && item.content.conversationId === from
            ? { ...item, content: { kind: "chat" as const, ...chat(to) } }
            : item,
        ),
      }));
    goOn("one", "next");
    expect(listed()).toEqual([entry("next"), entry("two")]);
    goOn("next", "two");
    expect(listed()).toEqual([entry("two")]);
  });

  it("are read without what has the wrong shape, each once, and only the first ten", async () => {
    const good = Array.from({ length: 12 }, (_, i) => entry(`c${i}`));
    writeSealedItem(
      CHAT_WINDOWS,
      JSON.stringify({
        state: {
          chats: [
            null,
            "c0",
            [],
            { ...entry("x"), width: "480" },
            { ...entry("x"), width: 0 },
            { ...entry("x"), height: null },
            { ...entry("x"), workspaceId: 1 },
            { ...entry("x"), conversationId: "" },
            { workspaceId: "ws-1", width: 480, height: 640 },
            { ...good[0], more: true },
            good[0],
            ...good.slice(1),
          ],
        },
        version: 0,
      }),
    );
    expect(await afterRestart()).toEqual(good.slice(0, 10));
  });

  it.each([
    ["is no list", { state: { chats: { length: 1 } }, version: 0 }],
    ["has no state", { version: 0 }],
  ])("are none when what was stored %s", async (_name, stored) => {
    writeSealedItem(CHAT_WINDOWS, JSON.stringify(stored));
    expect(await afterRestart()).toEqual([]);
  });

  it("are said to reopen from the unlock until they do", async () => {
    open("one");
    expect(waits("ws-1", "one")).toBe(false);
    closeAllSmallWindows();
    await afterRestart();
    expect(waits("ws-1", "one")).toBe(true);
    expect(waits("ws-2", "one")).toBe(false);
    lockVault();
    expect(waits("ws-1", "one")).toBe(false);
  });
});
