import "fake-indexeddb/auto";
import { ClientError } from "graphql-request";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const server = vi.hoisted(() => ({ capabilities: ["projects"] as string[] }));
vi.mock("../../updater/api/serverCapabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../updater/api/serverCapabilities")>()),
  serverHasCapability: async (capability: string) => server.capabilities.includes(capability),
}));
vi.mock("../../agents/acp/agentRunner", () => ({
  allowAgentProgram: vi.fn(() => Promise.resolve(true)),
  forgetAgentProgram: vi.fn(() => Promise.resolve()),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
const saveHome = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../../home/api/homeLayoutApi", () => ({ saveHomeLayout: saveHome }));

import { lockVault } from "../../../core/accountVault/accountVault";
import type { Project as ServerProject } from "../../../core/graphql/generated/schema-types";
import { unlockTestVault } from "../../../test/accountVault";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { useHomeLayoutStore } from "../../home/state/useHomeLayoutStore";
import { makeProject } from "../__fixtures__/projects";
import { EMPTY_SYNC, useProjectsStore, type Project } from "../state/useProjectsStore";
import {
  flushProjectChanges,
  fromServerProject,
  resetProjectSyncForTests,
  syncProjects,
  takeServerProjects,
  toServerProject,
} from "./projectSyncApi";

const EARLY = "2026-12-10T08:00:00.000Z";
const MIDDLE = "2026-12-10T09:00:00.000Z";
const LATE = "2026-12-10T10:00:00.000Z";

const store = () => useProjectsStore.getState();
const projectOf = (id: string) => store().projects.find((project) => project.id === id);

/** A live project as the server sends it. */
function served(id: string, name: string, editedAt: string, fields: Partial<ServerProject> = {}) {
  return { id, name, places: {}, links: [], editedAt, deleted: false, ...fields };
}

/** A deleted project as the server sends it. */
function deleted(id: string, editedAt: string): ServerProject {
  return { id, name: null, places: null, links: null, editedAt, deleted: true };
}

/** What the server answers each operation with, by operation name. */
type Handler = (vars: Record<string, unknown>) => unknown;
let handlers: Record<string, Handler> = {};

function calls(name: string): Record<string, unknown>[] {
  return requestMock.mock.calls
    .filter(([doc]) => String(doc).includes(name))
    .map(([, vars]) => vars as Record<string, unknown>);
}

function refusal(code: string, message: string): ClientError {
  return new ClientError(
    { errors: [{ message, extensions: { code } }], status: 200, headers: {} },
    { query: "mutation SaveProject" },
  );
}

function setProjects(projects: Project[], sync = EMPTY_SYNC) {
  useProjectsStore.setState({ projects, lastOpenedId: null, sync });
}

beforeEach(async () => {
  resetProjectSyncForTests();
  server.capabilities = ["projects"];
  handlers = {
    "query Projects": () => ({ projects: { projects: [] } }),
    "mutation SaveProject": (vars) => ({
      saveProject: {
        stored: true,
        project: served(
          (vars.project as { id: string }).id,
          (vars.project as { name: string }).name,
          vars.editedAt as string,
        ),
      },
    }),
    "mutation DeleteProject": (vars) => ({
      deleteProject: { stored: true, project: deleted(vars.id as string, vars.editedAt as string) },
    }),
  };
  requestMock.mockReset();
  requestMock.mockImplementation(async (doc: unknown, vars: Record<string, unknown>) => {
    const name = Object.keys(handlers).find((key) => String(doc).includes(key));
    if (!name) throw new Error(`unexpected request: ${String(doc)}`);
    return handlers[name](vars);
  });
  saveHome.mockClear();
  await unlockTestVault();
  setProjects([]);
});

afterEach(() => {
  lockVault();
  useConnectedAgentsStore.setState({ agents: [] });
});

describe("mapping to the server", () => {
  it("sends the workspaces held, a whole one without channels, and labels links by title or host, without control characters", () => {
    const project = makeProject("p", "Re\tlay", {
      w1: { all: true, channelIds: ["c1"] },
      w2: { all: false, channelIds: ["c2", "c3", "c2"] },
      w3: { all: false, channelIds: [] },
    });
    project.about.links = [
      { id: "l1", title: "  Board  ", url: "https://example.org/board" },
      { id: "l2", title: " \u0007", url: "https://docs.example.org/a" },
      { id: "l4", title: "Pasted\ttitle", url: "https://example.org/pasted" },
      { id: "l3", title: "x".repeat(100), url: "https://example.org/" },
    ];
    expect(toServerProject(project)).toEqual({
      id: "p",
      name: "Relay",
      places: {
        w1: { all: true, channelIds: [] },
        w2: { all: false, channelIds: ["c2", "c3"] },
      },
      links: [
        { label: "Board", url: "https://example.org/board" },
        { label: "docs.example.org", url: "https://docs.example.org/a" },
        { label: "Pastedtitle", url: "https://example.org/pasted" },
        { label: "x".repeat(80), url: "https://example.org/" },
      ],
    });
  });
});

describe("mapping from the server", () => {
  it("keeps a link's id where the address at its position is the same", () => {
    const local = makeProject("p", "Relay", {});
    local.about.links = [
      { id: "l1", title: "Board", url: "https://example.org/board" },
      { id: "l2", title: "Docs", url: "https://example.org/docs" },
    ];
    const about = fromServerProject(
      served("p", "Relay renamed", LATE, {
        places: { w1: { all: false, channelIds: ["c1"] }, bad: { all: "no" } },
        links: [
          { label: "The board", url: "https://example.org/board" },
          { label: "Wiki", url: "https://example.org/wiki" },
          { label: "Script", url: "javascript:alert(1)" },
        ],
      }),
      local,
    );
    expect(about).toEqual({
      name: "Relay renamed",
      places: { w1: { all: false, channelIds: ["c1"] } },
      links: [
        { id: "l1", title: "The board", url: "https://example.org/board" },
        { id: expect.any(String), title: "Wiki", url: "https://example.org/wiki" },
      ],
      editedAt: LATE,
    });
    expect(about?.links[1].id).not.toBe("l2");
  });

  it("reads nothing from a project without a name", () => {
    expect(fromServerProject(deleted("p", LATE), undefined)).toBeNull();
  });
});

describe("taking the server's list", () => {
  beforeEach(() => {
    // Nothing is sent, so what the merge keeps to send stays to be looked at.
    server.capabilities = [];
  });

  it("leaves a project with a change waiting to that change", () => {
    setProjects([makeProject("p", "Mine", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    takeServerProjects([served("p", "Theirs", LATE), deleted("q", LATE)]);
    expect(projectOf("p")?.about.name).toBe("Mine");
    expect(store().sync.pending).toEqual({ p: { kind: "save", editedAt: EARLY } });
  });

  it("removes a project deleted elsewhere no earlier than its last edit, and cleans up after it", async () => {
    useConnectedAgentsStore.setState({
      agents: [
        {
          id: "agent-1",
          name: "Claude Code in Relay",
          tokenHash: "hash",
          pairedAt: EARLY,
          grants: {},
          pluginApprovals: {},
          commandApprovals: [],
          projectId: "p",
        },
      ],
    });
    useHomeLayoutStore.setState({
      copy: {
        layout: {
          version: 1,
          boxes: [{ id: "b", kind: "project", width: "half", settings: { projectId: "p" } }],
        },
        editedAt: EARLY,
      },
      pending: null,
    });
    setProjects([
      makeProject(
        "p",
        "Relay",
        {},
        { identities: { prof: { agentId: "agent-1", token: "rimagent_x" } } },
        MIDDLE,
      ),
      makeProject("q", "Site", {}, {}, MIDDLE),
    ]);
    takeServerProjects([deleted("p", MIDDLE), deleted("q", LATE)]);
    expect(store().projects).toEqual([]);
    expect(store().sync).toEqual(EMPTY_SYNC);
    expect(useConnectedAgentsStore.getState().agents).toEqual([]);
    await vi.waitFor(() => expect(saveHome).toHaveBeenCalled());
  });

  it("keeps a save of a project edited after it was deleted elsewhere", () => {
    setProjects([makeProject("p", "Relay", {}, {}, LATE)]);
    takeServerProjects([deleted("p", MIDDLE)]);
    expect(projectOf("p")).toBeDefined();
    expect(store().sync.pending).toEqual({ p: { kind: "save", editedAt: LATE } });
  });

  it("adds a project made elsewhere, with nothing of this device's own", () => {
    takeServerProjects([served("p", "Relay", MIDDLE)]);
    expect(store().projects).toEqual([makeProject("p", "Relay", {}, {}, MIDDLE)]);
    expect(store().sync).toEqual(EMPTY_SYNC);
  });

  it("takes the newer copy of the server, sends the newer copy of this device, and leaves equal ones", () => {
    setProjects([
      makeProject("older", "Older here", {}, { folder: "/work" }, EARLY),
      makeProject("newer", "Newer here", {}, {}, LATE),
      makeProject("same", "Same here", {}, {}, MIDDLE),
    ]);
    takeServerProjects([
      served("older", "Newer there", MIDDLE),
      served("newer", "Older there", MIDDLE),
      served("same", "Same there", MIDDLE),
    ]);
    expect(projectOf("older")?.about).toMatchObject({ name: "Newer there", editedAt: MIDDLE });
    expect(projectOf("older")?.local.folder).toBe("/work");
    expect(projectOf("newer")?.about.name).toBe("Newer here");
    expect(projectOf("same")?.about.name).toBe("Same here");
    expect(store().sync.pending).toEqual({ newer: { kind: "save", editedAt: LATE } });
  });

  it("keeps a save of a project the server lacks, unless it refused it", () => {
    setProjects(
      [makeProject("new", "New", {}, {}, MIDDLE), makeProject("bad", "Bad", {}, {}, MIDDLE)],
      { pending: {}, refused: { bad: "Too long" } },
    );
    takeServerProjects([]);
    expect(store().sync.pending).toEqual({ new: { kind: "save", editedAt: MIDDLE } });
  });
});

describe("sending changes", () => {
  it("sends a new project and takes the time the server stored", async () => {
    handlers["mutation SaveProject"] = (vars) => ({
      saveProject: {
        stored: true,
        project: served((vars.project as { id: string }).id, "Relay", EARLY),
      },
    });
    const id = store().add({
      name: "Relay",
      places: { w1: { all: true, channelIds: [] } },
      folder: "/work",
      profileId: null,
      model: null,
      agentsRead: false,
    });
    await flushProjectChanges();
    const [vars] = calls("mutation SaveProject");
    expect(vars).toEqual({
      project: { id, name: "Relay", places: { w1: { all: true, channelIds: [] } }, links: [] },
      editedAt: projectOf(id)?.createdAt,
    });
    expect(store().sync.pending).toEqual({});
    expect(projectOf(id)?.about.editedAt).toBe(EARLY);
  });

  it("sends a deletion, and nothing more once the server took it", async () => {
    setProjects([makeProject("p", "Relay", {}, {}, EARLY)]);
    store().remove("p");
    await flushProjectChanges();
    expect(calls("mutation DeleteProject")).toEqual([{ id: "p", editedAt: expect.any(String) }]);
    expect(store().sync.pending).toEqual({});
  });

  it("shows the server's copy when it kept a later edit", async () => {
    setProjects([makeProject("p", "Mine", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    handlers["mutation SaveProject"] = () => ({
      saveProject: { stored: false, project: served("p", "Theirs", LATE) },
    });
    await flushProjectChanges();
    expect(projectOf("p")?.about).toMatchObject({ name: "Theirs", editedAt: LATE });
    expect(store().sync.pending).toEqual({});
  });

  it("removes a project whose deletion the server kept over this save", async () => {
    setProjects([makeProject("p", "Mine", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    handlers["mutation SaveProject"] = () => ({
      saveProject: { stored: false, project: deleted("p", LATE) },
    });
    await flushProjectChanges();
    expect(store().projects).toEqual([]);
    expect(store().sync).toEqual(EMPTY_SYNC);
  });

  it("keeps a change while the server cannot be reached, and sends it once it can", async () => {
    setProjects([makeProject("p", "Relay", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    handlers["mutation SaveProject"] = () => {
      throw new TypeError("Failed to fetch");
    };
    await flushProjectChanges();
    expect(store().sync.pending).toEqual({ p: { kind: "save", editedAt: EARLY } });
    expect(calls("mutation SaveProject")).toHaveLength(1);

    handlers["mutation SaveProject"] = () => ({
      saveProject: { stored: true, project: served("p", "Relay", EARLY) },
    });
    await flushProjectChanges();
    expect(store().sync.pending).toEqual({});
  });

  it("keeps the server's reason for a refused save and does not send it again until it changes", async () => {
    setProjects([makeProject("p", "Relay", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    handlers["mutation SaveProject"] = () => {
      throw refusal("VALIDATION", "A person keeps at most 100 projects");
    };
    await flushProjectChanges();
    expect(store().sync).toEqual({
      pending: {},
      refused: { p: "A person keeps at most 100 projects" },
    });

    await syncProjects();
    expect(calls("mutation SaveProject")).toHaveLength(1);

    handlers["mutation SaveProject"] = () => ({
      saveProject: { stored: true, project: served("p", "Renamed", LATE) },
    });
    store().change("p", { ...store().projects[0].local, name: "Renamed", places: {} });
    await flushProjectChanges();
    expect(calls("mutation SaveProject")).toHaveLength(2);
    expect(store().sync).toEqual(EMPTY_SYNC);
  });

  it("keeps an edit made while the one before it was being sent", async () => {
    setProjects([makeProject("p", "Relay", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    let answer: () => void = () => undefined;
    handlers["mutation SaveProject"] = () =>
      new Promise((resolve) => {
        answer = () =>
          resolve({ saveProject: { stored: true, project: served("p", "Relay", EARLY) } });
      });
    const sending = flushProjectChanges();
    await vi.waitFor(() => expect(calls("mutation SaveProject")).toHaveLength(1));
    store().setLinks("p", [{ id: "l1", title: "Board", url: "https://example.org/" }]);
    const edited = projectOf("p")!.about.editedAt;
    handlers["mutation SaveProject"] = (vars) => ({
      saveProject: { stored: true, project: served("p", "Relay", vars.editedAt as string) },
    });
    answer();
    await sending;
    await flushProjectChanges();
    const sent = calls("mutation SaveProject");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ editedAt: edited });
    expect(projectOf("p")?.about.editedAt).toBe(edited);
    expect(store().sync.pending).toEqual({});
  });

  it("stops syncing for the session when the server refuses this account its projects", async () => {
    setProjects(
      [makeProject("p", "Relay", {}, {}, EARLY), makeProject("q", "Site", {}, {}, LATE)],
      {
        pending: {
          p: { kind: "save", editedAt: EARLY },
          q: { kind: "save", editedAt: LATE },
        },
        refused: {},
      },
    );
    handlers["mutation SaveProject"] = () => {
      throw refusal("FORBIDDEN", "Your projects live at your home server");
    };
    await flushProjectChanges();
    await syncProjects();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(store().sync.pending).toEqual({ q: { kind: "save", editedAt: LATE } });
  });

  it("asks a server without projects nothing and keeps what waits", async () => {
    server.capabilities = [];
    setProjects([makeProject("p", "Relay", {}, {}, EARLY)], {
      pending: { p: { kind: "save", editedAt: EARLY } },
      refused: {},
    });
    await syncProjects();
    store().change("p", { ...store().projects[0].local, name: "Renamed", places: {} });
    await flushProjectChanges();
    expect(requestMock).not.toHaveBeenCalled();
    expect(store().sync.pending.p.kind).toBe("save");
  });
});

describe("syncing", () => {
  it("fetches the list, takes what is newer, then sends what waits", async () => {
    setProjects([makeProject("mine", "Mine", {}, {}, EARLY)]);
    handlers["query Projects"] = () => ({
      projects: { projects: [served("theirs", "Theirs", MIDDLE)] },
    });
    await syncProjects();
    expect(store().projects.map((project) => project.id)).toEqual(["mine", "theirs"]);
    expect(calls("mutation SaveProject")).toEqual([
      { project: expect.objectContaining({ id: "mine" }), editedAt: EARLY },
    ]);
    expect(store().sync).toEqual(EMPTY_SYNC);
  });

  it("asks nothing while the account is locked", async () => {
    lockVault();
    await syncProjects();
    expect(requestMock).not.toHaveBeenCalled();
  });
});
