import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@tauri-apps/api/window",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeWindowModule,
);
vi.mock(
  "@tauri-apps/api/event",
  async () => (await import("../../../test/fakeDesktopWindows")).fakeEventModule,
);
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
const desktop = vi.hoisted(() => ({ show: vi.fn(() => Promise.resolve()) }));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: desktop.show,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { useToastStore } from "../../../shared/toast/useToastStore";
import { asked } from "../../../test/fakeDesktopWindows";
import {
  allowSmallWindows,
  onlySmallWindow,
  openedSmallWindow,
  resetSmallWindows,
} from "../../../test/fakeSmallWindows";
import { openSmallWindow } from "../../windows/runtime/smallWindows";
import { isViewingAgentSession, notifyAgentSession } from "./agentSessionNotifications";

const notice = (key: string) =>
  ({ kind: "waiting", key, agentName: "Fake Agent", title: "Fix the build" }) as const;

const titles = () => useToastStore.getState().toasts.map((item) => item.title);

describe("the notices of a session in a window of its own", () => {
  const focused = { main: false, small: false };

  beforeEach(async () => {
    focused.main = false;
    focused.small = false;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused.main);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    allowSmallWindows();
    openSmallWindow({ kind: "agent-session", key: "a" });
    const doc = (await openedSmallWindow()).win.document;
    vi.spyOn(doc, "hasFocus").mockImplementation(() => focused.small);
    vi.spyOn(doc, "visibilityState", "get").mockReturnValue("visible");
    useShellStore.getState().setMainSurface({ kind: "agent-session", key: "a" });
  });

  afterEach(() => {
    resetSmallWindows();
    useToastStore.setState({ toasts: [] });
    useShellStore.getState().reset();
    desktop.show.mockClear();
    vi.restoreAllMocks();
  });

  it("says nothing while its window is focused", () => {
    focused.small = true;
    notifyAgentSession(notice("a"));
    expect(titles()).toEqual([]);
    expect(desktop.show).not.toHaveBeenCalled();
  });

  it("is a toast at the main window, whose page is only a note, and Open goes to its window", async () => {
    focused.main = true;
    notifyAgentSession(notice("a"));
    expect(titles()).toEqual(["Fake Agent is waiting for you"]);
    useToastStore.getState().toasts[0].action?.onClick();
    const { id } = onlySmallWindow();
    await vi.waitFor(() => expect(asked).toContain(`${id} setFocus`));
  });

  it("is a toast about another session at the small window", () => {
    focused.small = true;
    notifyAgentSession(notice("b"));
    expect(titles()).toEqual(["Fake Agent is waiting for you"]);
    expect(desktop.show).not.toHaveBeenCalled();
  });

  it("is a desktop notification with no RIM window focused", () => {
    notifyAgentSession(notice("a"));
    expect(titles()).toEqual([]);
    expect(desktop.show).toHaveBeenCalledWith(
      expect.objectContaining({ extra: { rimAgentSession: { key: "a" } } }),
    );
  });

  it("counts a session in a window as seen, whatever the main window shows", () => {
    useShellStore.getState().setMainSurface({ kind: "home" });
    expect(isViewingAgentSession("a")).toBe(true);
    expect(isViewingAgentSession("b")).toBe(false);
  });
});
