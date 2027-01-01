import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { PresenceStatus } from "../../../core/graphql/generated/schema-types";
import { registerAppWindow } from "../../../shared/utils/appWindows";
import { DIRECT_SPACE_ID, startRelayWithDirectSpace } from "../../../test/directSpace";
import { otherWindow, removeOtherWindows } from "../../../test/otherWindow";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { usePresenceStore } from "../state/usePresenceStore";

const requestMock = vi.fn();

vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { useHeartbeat } from "./useHeartbeat";

const { ONLINE, AWAY } = PresenceStatus;

/** The heartbeats sent since last asked, as `workspace status`. */
function sent(): string[] {
  const beats = requestMock.mock.calls.map(
    ([, { input }]) => `${input.workspaceId} ${input.status}`,
  );
  requestMock.mockClear();
  return beats;
}

const own = () => usePresenceStore.getState().presenceMap["u-me"];
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Hides a window or shows it, as its page hears of it. */
function show(win: Window, state: DocumentVisibilityState) {
  vi.spyOn(win.document, "visibilityState", "get").mockReturnValue(state);
  win.document.dispatchEvent(new Event("visibilitychange"));
}

function beat(initial: readonly string[]) {
  return renderHook(({ ids }) => useHeartbeat(ids, "u-me"), { initialProps: { ids: initial } });
}

describe("useHeartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    requestMock.mockReset();
    requestMock.mockResolvedValue({ heartbeat: true });
    usePresenceStore.setState({ presenceMap: {}, selfId: null });
    show(window, "visible");
  });

  afterEach(() => {
    useRelayStore.getState().reset();
    removeOtherWindows();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("marks the viewer online in the presence store when it sends a heartbeat", () => {
    beat(["ws-1"]);

    expect(requestMock).toHaveBeenCalledWith(expect.anything(), {
      input: { workspaceId: "ws-1", status: ONLINE },
    });
    expect(own()).toBe(ONLINE);
  });

  it("goes on about every half a minute, and sends nothing with no live workspace", async () => {
    const { rerender } = beat(["ws-1"]);
    await wait(120_000);
    expect(sent()).toEqual(Array(4).fill("ws-1 ONLINE"));
    rerender({ ids: [] });
    await wait(120_000);
    expect(sent()).toEqual([]);
  });

  it("names every live workspace, never two within the ten seconds a server allows", async () => {
    const times: number[] = [];
    requestMock.mockImplementation(() => {
      times.push(Date.now());
      return Promise.resolve({ heartbeat: true });
    });
    beat(["ws-1", "ws-2"]);
    expect(sent()).toEqual(["ws-1 ONLINE"]);
    await wait(11_000);
    expect(sent()).toEqual(["ws-2 ONLINE"]);
    await wait(66_000);
    expect(sent()).toEqual(["ws-1 ONLINE", "ws-2 ONLINE"]);
    const gaps = times.slice(1).map((time, i) => time - times[i]);
    expect(Math.min(...gaps)).toBeGreaterThan(10_000);
  });

  it("counts the ten seconds for each server alone", () => {
    useRelayStore.setState({
      spaces: { remote: { spaceId: "remote", hostServerId: "rims1_host", kind: "workspace" } },
    } as unknown as Partial<ReturnType<typeof useRelayStore.getState>>);
    beat(["ws-1", "remote"]);
    expect(sent()).toEqual(["ws-1 ONLINE", "remote ONLINE"]);
  });

  it("is online again soon after a workspace is left, which the server takes for going offline", async () => {
    const { rerender } = beat(["ws-1", "ws-2"]);
    await wait(25_000);
    sent();
    rerender({ ids: ["ws-1"] });
    expect(sent()).toEqual([]);
    await wait(11_000);
    expect(sent()).toEqual(["ws-1 ONLINE"]);
  });

  it("names the next workspace at once after the direct space, whose events go on", async () => {
    startRelayWithDirectSpace();
    const { rerender } = beat([DIRECT_SPACE_ID]);
    await wait(10_500);
    sent();
    rerender({ ids: ["ws-1"] });
    expect(sent()).toEqual(["ws-1 ONLINE"]);
  });

  it("is away only while no RIM window is visible", async () => {
    beat(["ws-1"]);
    const small = otherWindow();
    const close = registerAppWindow("small-1", small);
    await wait(10_500);
    sent();

    show(window, "hidden");
    expect(own()).toBe(ONLINE);
    await wait(33_000);
    expect(sent()).toEqual(["ws-1 ONLINE"]);

    show(small, "hidden");
    expect(own()).toBe(AWAY);
    await wait(11_000);
    expect(sent()).toEqual(["ws-1 AWAY"]);

    show(small, "visible");
    expect(own()).toBe(ONLINE);
    close();
    expect(own()).toBe(AWAY);
  });
});
