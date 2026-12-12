import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const available = vi.hoisted(() => ({ agent: true }));
vi.mock("../../agent/agentAvailability", () => ({
  agentAvailable: () => available.agent,
  commandOfferedHere: () => available.agent,
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import type { AgentSession, AgentSessionStatus } from "../../agents/acp/agentSession";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { useStartAgentSessionStore } from "../../agents/state/useStartAgentSessionStore";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import {
  makeChannel,
  makeMention,
  makeNote,
  makeProject,
  serveProjects,
} from "../../projects/__fixtures__/projects";
import { useBriefStore } from "../../projects/state/useBriefStore";
import { useProjectsStore, type ProjectBrief } from "../../projects/state/useProjectsStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { HomeBoxGrid } from "../components/HomeBoxes";
import type { HomeBox } from "../layout/homeLayout";
import type { HomeBoxData } from "./registry";
import { readProjectSettings } from "./settings";

const HOUR = 3_600_000;

function brief(readyAt: string | null, text: string): ProjectBrief {
  return {
    askedAt: "2026-12-10T08:00:00.000Z",
    readyAt,
    sessionKey: "s1",
    agentName: "Claude Code",
    text,
    given: [],
    channels: 0,
    cut: false,
    unreadable: 0,
  };
}

const todayIso = () => new Date(Date.now() - HOUR).toISOString();
const olderIso = () => new Date(Date.now() - 50 * HOUR).toISOString();

function session(status: AgentSessionStatus): AgentSession {
  return {
    status,
    getSnapshot: () => ({ name: "Agent" }),
    subscribe: () => () => {},
  } as unknown as AgentSession;
}

const PLACES = { w1: { all: true, channelIds: [] } };

function renderBox(
  box: HomeBox,
  extra: { hidden?: string[]; onHide?: () => void; onRemove?: (id: string) => void } = {},
) {
  const data = { onRemoveBox: extra.onRemove } as unknown as HomeBoxData;
  return renderWithProviders(
    <HomeBoxGrid
      layout={{ version: 1, boxes: [box] }}
      hidden={extra.hidden ?? []}
      data={data}
      stale={false}
      onHide={extra.onHide ?? (() => undefined)}
      onFixSettings={() => undefined}
    />,
  );
}

const projectBox = (projectId: string, width: "half" | "full" = "half"): HomeBox => ({
  id: "project",
  kind: "project",
  width,
  settings: { projectId },
});

function setLocal(local: Partial<ReturnType<typeof makeProject>["local"]>) {
  useProjectsStore.setState({ projects: [makeProject("p", "Relay", PLACES, local)] });
}

describe("readProjectSettings", () => {
  it("reads a project id and ignores other keys", () => {
    expect(readProjectSettings({ projectId: "p", name: "Relay" })).toEqual({ projectId: "p" });
  });

  it("refuses a missing, empty, non-text or overlong id", () => {
    expect(readProjectSettings(undefined)).toBeNull();
    expect(readProjectSettings({})).toBeNull();
    expect(readProjectSettings({ projectId: "" })).toBeNull();
    expect(readProjectSettings({ projectId: 4 })).toBeNull();
    expect(readProjectSettings({ projectId: "x".repeat(129) })).toBeNull();
    expect(readProjectSettings({ projectId: "x".repeat(128) })).not.toBeNull();
  });
});

describe("Project box", () => {
  beforeEach(() => {
    // Midday, so an hour ago is still today on the local date.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0));
    requestMock.mockReset();
    available.agent = true;
    serveProjects(requestMock, {
      counts: { w1: {} },
      mentions: { w1: [] },
      channels: { w1: [] },
    });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
    useShellStore.getState().reset();
    useBriefStore.setState({ briefs: {}, readsOffFor: null });
    useRunningAgentSessionsStore.setState({ sessions: {}, projectIds: {}, unseen: {} });
    useStartAgentSessionStore.getState().close();
    setLocal({});
  });

  afterEach(() => {
    vi.useRealTimers();
    useRunningAgentSessionsStore.setState({ sessions: {}, projectIds: {}, unseen: {} });
  });

  it("is titled by the project's name and shows today's brief start as plain text", async () => {
    setLocal({
      brief: brief(todayIso(), "## **Start with #384.** See [the thread](https://x.test/t) `now`"),
    });
    renderBox(projectBox("p"));
    expect(screen.getByRole("heading", { name: "Relay" })).toBeInTheDocument();
    expect(screen.getByText("Start with #384. See the thread now")).toBeInTheDocument();
  });

  it("shows the note's headline when the brief is older than today", () => {
    setLocal({
      brief: brief(olderIso(), "Old brief text"),
      notes: [makeNote("n", "2026-12-09T18:57:00.000Z", { done: "Fixed", next: "Reproduce it" })],
    });
    renderBox(projectBox("p"));
    expect(screen.queryByText(/Old brief text/u)).not.toBeInTheDocument();
    expect(screen.getByText("Next:")).toBeInTheDocument();
    expect(screen.getByText(/Reproduce it/u)).toBeInTheDocument();
  });

  it("says so when there is neither a brief nor a note", () => {
    renderBox(projectBox("p"));
    expect(screen.getByText("No brief or note yet.")).toBeInTheDocument();
  });

  it("says what is new in words, and Nothing new when there is none", async () => {
    serveProjects(requestMock, {
      counts: { w1: { c1: 22 } },
      channels: { w1: [makeChannel("w1", "c1", "docs")] },
      mentions: { w1: [makeMention("n1", "w1", "c1"), makeMention("n2", "w1", "c1")] },
    });
    const view = renderBox(projectBox("p"));
    expect(await screen.findByText("2 mentions")).toBeInTheDocument();
    expect(screen.getByText("22 new messages")).toBeInTheDocument();
    view.unmount();
    serveProjects(requestMock, { counts: { w1: {} }, channels: { w1: [] }, mentions: { w1: [] } });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
    renderBox(projectBox("p"));
    expect(await screen.findByText("Nothing new")).toBeInTheDocument();
  });

  it("shows Read brief with a brief and Open project without, both opening the page", async () => {
    setLocal({ brief: brief(olderIso(), "Old") });
    const view = renderBox(projectBox("p"));
    await userEvent.click(screen.getByRole("button", { name: "Read brief" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "p" });
    view.unmount();
    useShellStore.getState().reset();
    setLocal({});
    renderBox(projectBox("p"));
    expect(screen.queryByRole("button", { name: "Read brief" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open project" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "p" });
  });

  it("opens the start dialog for the project from New session", async () => {
    setLocal({ folder: "/work/relay", profileId: "prof" });
    renderBox(projectBox("p"));
    await userEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(useStartAgentSessionStore.getState()).toMatchObject({
      open: true,
      start: { projectId: "p", profileId: "prof", folder: "/work/relay" },
    });
  });

  it("flags Needs you before Working before Brief ready", () => {
    setLocal({ brief: brief(todayIso(), "Ready brief") });
    renderBox(projectBox("p"));
    expect(screen.getByText("Brief ready")).toBeInTheDocument();
    act(() => {
      useBriefStore.setState({
        briefs: {
          p: {
            run: "r",
            projectId: "p",
            sessionKey: "k",
            agentName: "A",
            state: "reading",
            error: null,
          },
        },
      });
    });
    expect(screen.getByText("Working")).toBeInTheDocument();
    expect(screen.queryByText("Brief ready")).not.toBeInTheDocument();
    act(() => {
      useRunningAgentSessionsStore.setState({
        sessions: { k1: session("waiting") },
        projectIds: { k1: "p" },
      });
    });
    expect(screen.getByText("Needs you")).toBeInTheDocument();
    expect(screen.queryByText("Working")).not.toBeInTheDocument();
  });

  it("flags Working for a session that runs a turn, and ignores another project's", () => {
    renderBox(projectBox("p"));
    expect(screen.queryByText("Working")).not.toBeInTheDocument();
    act(() => {
      useRunningAgentSessionsStore.setState({
        sessions: { k1: session("working") },
        projectIds: { k1: "other" },
      });
    });
    expect(screen.queryByText("Working")).not.toBeInTheDocument();
    act(() => {
      useRunningAgentSessionsStore.setState({ projectIds: { k1: "p" } });
    });
    expect(screen.getByText("Working")).toBeInTheDocument();
  });

  it("does not flag a brief the project page already showed", () => {
    const ready = todayIso();
    setLocal({ brief: brief(ready, "Seen"), lastSeenBriefAt: ready });
    renderBox(projectBox("p"));
    expect(screen.queryByText("Brief ready")).not.toBeInTheDocument();
  });

  it("shows the brief and the note side by side at full width", () => {
    setLocal({
      brief: brief(todayIso(), "Start with the relay"),
      notes: [makeNote("n", "2026-12-09T18:57:00.000Z", { open: "Logs", next: "Reproduce it" })],
    });
    renderBox(projectBox("p", "full"));
    expect(screen.getByText("Start with the relay")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("Next")).toBeInTheDocument();
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
  });

  it("marks nothing read and sends no mutation while it shows", async () => {
    setLocal({ brief: brief(todayIso(), "Brief") });
    renderBox(projectBox("p", "full"));
    await screen.findByText("Nothing new");
    const sent = requestMock.mock.calls.map(([query]) => String(query));
    expect(sent.filter((query) => /mutation/u.test(query))).toEqual([]);
    expect(sent.filter((query) => /Messages|markRead|MarkRead/u.test(query))).toEqual([]);
  });

  describe("on a device without the project", () => {
    beforeEach(() => useProjectsStore.setState({ projects: [] }));

    it("is one line that never shows the id", () => {
      renderBox(projectBox("secret-id"));
      expect(screen.getByText("This project isn't on this device.")).toBeInTheDocument();
      expect(screen.queryByText(/secret-id/u)).not.toBeInTheDocument();
    });

    it("hides the box on this device with Don't show on this device", async () => {
      const onHide = vi.fn();
      const view = renderBox(projectBox("gone"), { onHide });
      await userEvent.click(screen.getByRole("button", { name: "Don't show on this device" }));
      expect(onHide).toHaveBeenCalledWith("project");
      view.unmount();
      renderBox(projectBox("gone"), { hidden: ["project"] });
      expect(screen.queryByText("This project isn't on this device.")).not.toBeInTheDocument();
    });

    it("removes the box from the layout with Remove", async () => {
      const onRemove = vi.fn();
      renderBox(projectBox("gone"), { onRemove });
      await userEvent.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(onRemove).toHaveBeenCalledWith("project"));
    });
  });
});
