import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { lockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage, readSealedItem } from "../../../core/accountVault/sealedStorage";
import { unlockTestVault } from "../../../test/accountVault";
import { makeProject } from "../__fixtures__/projects";
import { NOTE_FIELD_LENGTH } from "./handoffNote";
import { defaultTeams } from "./projectTeam";
import {
  EMPTY_SYNC,
  BRIEF_LENGTH,
  BRIEF_PROMPT_LENGTH,
  DEFAULT_BRIEF_PROMPT,
  migrateProjects,
  PROJECT_NOTES_LIMIT,
  readWebAddress,
  useProjectsStore,
  type HandoffNote,
  type ProjectBrief,
  type ProjectInput,
} from "./useProjectsStore";

const BRIEF: ProjectBrief = {
  askedAt: "2026-12-11T07:40:00.000Z",
  readyAt: "2026-12-11T07:47:00.000Z",
  sessionKey: "s1",
  agentName: "Claude Code",
  text: "**Start with #384.**",
  given: [{ workspaceId: "w1", channelId: "c1", messageId: "m1" }],
  channels: 1,
  cut: false,
  unreadable: 0,
};

const INPUT: ProjectInput = {
  name: "RIM relay",
  places: { w1: { all: false, channelIds: ["c1"] } },
  folder: "/home/me/relay",
  profileId: "p1",
  agentsRead: false,
};

const store = () => useProjectsStore.getState();

describe("useProjectsStore", () => {
  beforeEach(() => {
    useProjectsStore.setState({ projects: [], lastOpenedId: null, sync: EMPTY_SYNC });
  });

  it("adds projects in the order they are made", () => {
    const first = store().add(INPUT);
    const second = store().add({ ...INPUT, name: "Another" });
    expect(store().projects.map((project) => project.id)).toEqual([first, second]);
    expect(store().projects[0]).toEqual({
      id: first,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
      about: {
        name: "RIM relay",
        places: INPUT.places,
        links: [],
        editedAt: store().projects[0].createdAt,
      },
      local: {
        folder: "/home/me/relay",
        profileId: "p1",
        agentsRead: false,
        posting: { kind: "ask" },
        notes: [],
        identities: {},
        ownRimConnections: {},
        brief: null,
        briefPrompt: null,
        lastSeenBriefAt: null,
        teams: defaultTeams(),
      },
    });
  });

  it("keeps and forgets a program's identity, and keeps it through a change", () => {
    const id = store().add(INPUT);
    store().setIdentity(id, "p1", { agentId: "id-1", token: "rimagent_fake" });
    store().addNote(id, { done: "Done", open: "", next: "" }, null);
    store().change(id, { ...INPUT, agentsRead: true });
    expect(store().projects[0].local.identities).toEqual({
      p1: { agentId: "id-1", token: "rimagent_fake" },
    });
    expect(store().projects[0].local.notes).toHaveLength(1);
    store().setIdentity(id, "p1", null);
    expect(store().projects[0].local.identities).toEqual({});
  });

  describe("where agents post without asking", () => {
    const READING: ProjectInput = {
      ...INPUT,
      places: { w1: { all: false, channelIds: ["c1", "c2"] } },
      agentsRead: true,
    };
    const CHOSEN = { kind: "chosen" as const, channels: { w1: ["c1", "c2"] } };
    const posting = () => store().projects[0].local.posting;

    it("starts as asking, keeps to what they may read, and is not sent", () => {
      const id = store().add(READING);
      useProjectsStore.setState({ sync: EMPTY_SYNC });
      expect(posting()).toEqual({ kind: "ask" });
      store().setPosting(id, { kind: "chosen", channels: { w1: ["c1", "c9"], w2: ["c1"] } });
      expect(posting()).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
      expect(store().sync).toEqual(EMPTY_SYNC);
    });

    it("can't be turned on while they may not read", () => {
      const id = store().add({ ...READING, agentsRead: false });
      store().setPosting(id, { kind: "all" });
      expect(posting()).toEqual({ kind: "ask" });
    });

    it("loses a channel that leaves the project, which doesn't come back with it", () => {
      const id = store().add(READING);
      store().setPosting(id, CHOSEN);
      store().change(id, { ...READING, places: { w1: { all: false, channelIds: ["c1"] } } });
      expect(posting()).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
      store().change(id, READING);
      expect(posting()).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
    });

    it.each([CHOSEN, { kind: "all" as const }])("ends with reading, for good: %o", (setting) => {
      const id = store().add(READING);
      store().setPosting(id, setting);
      store().change(id, { ...READING, agentsRead: false });
      expect(posting()).toEqual({ kind: "ask" });
      store().change(id, READING);
      expect(posting()).toEqual({ kind: "ask" });
    });

    it("gets no channel when one is added for the agents to read", () => {
      const id = store().add(READING);
      store().setPosting(id, { kind: "chosen", channels: { w1: ["c1"] } });
      store().addChannelForAgents(id, "w1", "c3");
      expect(posting()).toEqual({ kind: "chosen", channels: { w1: ["c1"] } });
      const off = store().add({ ...READING, agentsRead: false });
      store().addChannelForAgents(off, "w1", "c3");
      expect(store().projects[1].local.posting).toEqual({ kind: "ask" });
    });

    it("follows the places another device left the project with", () => {
      const id = store().add(READING);
      store().setPosting(id, CHOSEN);
      const about = {
        ...store().projects[0].about,
        places: { w1: { all: false, channelIds: ["c2"] } },
      };
      store().takeRemote(id, about);
      expect(posting()).toEqual({ kind: "chosen", channels: { w1: ["c2"] } });
      store().takeRemote(id, { ...about, places: {} });
      expect(posting()).toEqual({ kind: "ask" });
      store().takeRemote("new", about);
      expect(store().projects[1].local.posting).toEqual({ kind: "ask" });
    });
  });

  it("keeps the team settings cleaned, without a change to send", () => {
    const id = store().add(INPUT);
    store().settleChange(id, store().sync.pending[id].editedAt);
    const editedAt = store().projects[0].about.editedAt;
    store().setTeams(id, {
      on: true,
      teams: [
        {
          id: "t1",
          name: " Frontend ",
          programs: { p1: { models: ["opus", "opus", ""] }, p2: { models: "any" } },
          maxWorkers: 12,
          reportChannel: { workspaceId: "w1", channelId: "" },
          leadInstructions: " Plan first. ",
          workerInstructions: "",
        },
        {
          id: "t2",
          name: "frontend",
          programs: {},
          maxWorkers: 3,
          reportChannel: null,
          leadInstructions: "",
          workerInstructions: "",
        },
      ],
    });
    expect(store().projects[0].local.teams).toEqual({
      on: true,
      teams: [
        {
          id: "t1",
          name: "Frontend",
          programs: {
            p1: { models: ["opus"], defaultModel: null },
            p2: { models: "any", defaultModel: null },
          },
          maxWorkers: 5,
          reportChannel: null,
          leadInstructions: "Plan first.",
          workerInstructions: "",
        },
      ],
    });
    expect(store().projects[0].about.editedAt).toBe(editedAt);
    expect(store().sync.pending).toEqual({});
    store().setTeams("missing", defaultTeams());
    expect(store().projects).toHaveLength(1);
  });

  it("adds a channel for the project's agents and lets them read", () => {
    const id = store().add(INPUT);
    expect(store().addChannelForAgents(id, "w1", "c2")).toBe(true);
    expect(store().projects[0].about.places).toEqual({
      w1: { all: false, channelIds: ["c1", "c2"] },
    });
    expect(store().projects[0].local.agentsRead).toBe(true);
    expect(store().addChannelForAgents(id, "w1", "c2")).toBe(true);
    expect(store().projects[0].about.places).toEqual({
      w1: { all: false, channelIds: ["c1", "c2"] },
    });
    expect(store().addChannelForAgents("gone", "w1", "c3")).toBe(false);
  });

  it("changes what the form sets and keeps the links", () => {
    const id = store().add(INPUT);
    const other = store().add(INPUT);
    const links = [{ id: "l1", title: "Docs", url: "https://example.org/" }];
    store().setLinks(id, links);
    store().change(id, {
      name: "Renamed",
      places: { w2: { all: true, channelIds: [] } },
      folder: null,
      profileId: null,
      agentsRead: false,
    });
    expect(store().projects[0]).toMatchObject({
      id,
      about: { name: "Renamed", places: { w2: { all: true, channelIds: [] } }, links },
      local: { folder: null, profileId: null, agentsRead: false },
    });
    expect(store().projects[1]).toMatchObject({ id: other, about: { name: "RIM relay" } });
  });

  it("forgets the project opened last when it is removed, and only then", () => {
    const first = store().add(INPUT);
    const second = store().add(INPUT);
    store().opened(first);
    store().remove(second);
    expect(store().lastOpenedId).toBe(first);
    store().remove(first);
    expect(store()).toMatchObject({ projects: [], lastOpenedId: null });
  });

  describe("handoff notes", () => {
    const FIELDS = { done: "Fixed it", open: "", next: "Ship it" };

    it("adds a note as the newest, trimmed, with its session", () => {
      const id = store().add(INPUT);
      const first = store().addNote(id, { ...FIELDS, done: "  Fixed it \n" }, "s1");
      const second = store().addNote(id, { done: "", open: "Flaky test", next: "" }, null);
      const notes = store().projects[0].local.notes;
      expect(notes.map((note) => note.id)).toEqual([second, first]);
      expect(notes[1]).toEqual({
        id: first,
        savedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
        editedAt: null,
        done: "Fixed it",
        open: "",
        next: "Ship it",
        sessionKey: "s1",
      });
      expect(notes[0].sessionKey).toBeNull();
    });

    it("refuses an empty note, and one for a project that is not there", () => {
      const id = store().add(INPUT);
      expect(store().addNote(id, { done: " ", open: "\n", next: "" }, null)).toBeNull();
      expect(store().addNote("gone", FIELDS, null)).toBeNull();
      expect(store().projects[0].local.notes).toEqual([]);
    });

    it("keeps the newest notes up to the limit, each field cut to its length", () => {
      const id = store().add(INPUT);
      for (let i = 0; i < PROJECT_NOTES_LIMIT + 2; i++) {
        store().addNote(id, { ...FIELDS, done: `Note ${i}` }, null);
      }
      store().addNote(id, { ...FIELDS, next: "x".repeat(NOTE_FIELD_LENGTH + 5) }, null);
      const notes = store().projects[0].local.notes;
      expect(notes).toHaveLength(PROJECT_NOTES_LIMIT);
      expect(notes[0].next).toHaveLength(NOTE_FIELD_LENGTH);
      expect(notes[1].done).toBe(`Note ${PROJECT_NOTES_LIMIT + 1}`);
      expect(notes.at(-1)!.done).toBe("Note 3");
    });

    it("edits a note, keeping when it was saved", () => {
      const id = store().add(INPUT);
      const noteId = store().addNote(id, FIELDS, "s1")!;
      const { savedAt } = store().projects[0].local.notes[0];
      expect(store().editNote(id, noteId, { done: "Fixed it", open: "One more", next: "" })).toBe(
        true,
      );
      expect(store().projects[0].local.notes[0]).toMatchObject({
        id: noteId,
        savedAt,
        editedAt: expect.stringMatching(/^\d{4}-/u),
        open: "One more",
        next: "",
        sessionKey: "s1",
      });
      expect(store().editNote(id, noteId, { done: "", open: "", next: " " })).toBe(false);
      expect(store().editNote(id, "other", FIELDS)).toBe(false);
      expect(store().projects[0].local.notes[0].open).toBe("One more");
    });

    it("keeps the notes when the form changes the project", () => {
      const id = store().add(INPUT);
      store().addNote(id, FIELDS, null);
      store().change(id, { ...INPUT, name: "Renamed" });
      expect(store().projects[0].local.notes).toHaveLength(1);
    });
  });

  describe("briefs", () => {
    it("keeps the last brief, replacing the one before, through a change", () => {
      const id = store().add(INPUT);
      expect(store().setBrief(id, BRIEF)).toBe(true);
      const next = { ...BRIEF, sessionKey: "s2", text: "Newer", given: [] };
      expect(store().setBrief(id, next)).toBe(true);
      store().change(id, { ...INPUT, agentsRead: true });
      expect(store().projects[0].local.brief).toEqual(next);
    });

    it("never replaces the kept brief with an empty one", () => {
      const id = store().add(INPUT);
      store().setBrief(id, BRIEF);
      expect(store().setBrief(id, { ...BRIEF, text: "  \n " })).toBe(false);
      expect(store().setBrief("nowhere", BRIEF)).toBe(false);
      expect(store().projects[0].local.brief).toEqual(BRIEF);
    });

    it("cuts a long brief to its length", () => {
      const id = store().add(INPUT);
      store().setBrief(id, { ...BRIEF, text: "x".repeat(BRIEF_LENGTH + 10) });
      expect(store().projects[0].local.brief?.text).toHaveLength(BRIEF_LENGTH);
    });

    it("keeps the brief prompt, with blank or the default text as the default", () => {
      const id = store().add(INPUT);
      store().setBriefPrompt(id, "What changed?");
      expect(store().projects[0].local.briefPrompt).toBe("What changed?");
      store().setBriefPrompt(id, "   ");
      expect(store().projects[0].local.briefPrompt).toBeNull();
      store().setBriefPrompt(id, ` ${DEFAULT_BRIEF_PROMPT}\n`);
      expect(store().projects[0].local.briefPrompt).toBeNull();
      store().setBriefPrompt(id, "y".repeat(BRIEF_PROMPT_LENGTH + 5));
      expect(store().projects[0].local.briefPrompt).toHaveLength(BRIEF_PROMPT_LENGTH);
    });

    it("keeps which brief the project page last showed, and ignores an unknown project", () => {
      const id = store().add(INPUT);
      store().noteBriefSeen(id, "2026-12-10T08:00:00.000Z");
      expect(store().projects[0].local.lastSeenBriefAt).toBe("2026-12-10T08:00:00.000Z");
      store().noteBriefSeen("nope", "2026-12-11T08:00:00.000Z");
      expect(store().projects).toHaveLength(1);
      expect(store().projects[0].local.lastSeenBriefAt).toBe("2026-12-10T08:00:00.000Z");
    });
  });

  describe("changes kept to send", () => {
    const pending = () => store().sync.pending;

    it("keeps a save of a new project, made when it was", () => {
      const id = store().add(INPUT);
      const { editedAt } = store().projects[0].about;
      expect(pending()).toEqual({ [id]: { kind: "save", editedAt } });
    });

    it("keeps a save, with a new time, when the name, places or links change", () => {
      const id = store().add(INPUT);
      const before = "2026-01-01T00:00:00.000Z";
      const reset = () =>
        useProjectsStore.setState((state) => ({
          projects: state.projects.map((p) => ({ ...p, about: { ...p.about, editedAt: before } })),
          sync: EMPTY_SYNC,
        }));
      const changes: (() => void)[] = [
        () => store().change(id, { ...INPUT, name: "Renamed" }),
        () => store().change(id, { ...INPUT, name: "Renamed", places: {} }),
        () => store().setLinks(id, [{ id: "l1", title: "", url: "https://example.org/" }]),
        () => store().addChannelForAgents(id, "w2", "c9"),
      ];
      for (const change of changes) {
        reset();
        change();
        const { editedAt } = store().projects[0].about;
        expect(editedAt).not.toBe(before);
        expect(pending()).toEqual({ [id]: { kind: "save", editedAt } });
      }
    });

    it("keeps nothing for a change of what stays on this device", () => {
      const id = store().add(INPUT);
      useProjectsStore.setState({ sync: EMPTY_SYNC });
      const { editedAt } = store().projects[0].about;
      store().change(id, { ...INPUT, folder: "/elsewhere", agentsRead: true });
      store().change(id, { ...INPUT, places: { w1: { all: false, channelIds: ["c1"] } } });
      store().addChannelForAgents(id, "w1", "c1");
      store().addNote(id, { done: "Done", open: "", next: "" }, null);
      store().setBrief(id, BRIEF);
      store().setBriefPrompt(id, "What changed?");
      store().setIdentity(id, "p1", { agentId: "a1", token: "rimagent_fake" });
      store().opened(id);
      expect(pending()).toEqual({});
      expect(store().projects[0].about.editedAt).toBe(editedAt);
      expect(store().projects[0].local.agentsRead).toBe(true);
    });

    it("keeps a deletion after the project is gone, replacing its save", () => {
      const id = store().add(INPUT);
      store().remove(id);
      expect(store().projects).toEqual([]);
      expect(pending()[id]).toEqual({ kind: "delete", editedAt: expect.any(String) });
    });

    it("forgets a refusal at the next change and keeps its save", () => {
      const id = store().add(INPUT);
      store().refuse(id, "Too long");
      expect(store().sync.refused).toEqual({ [id]: "Too long" });
      store().change(id, { ...INPUT, name: "Shorter" });
      expect(store().sync.refused).toEqual({});
      expect(pending()[id].kind).toBe("save");
    });

    it("settles a change only while it is still the one kept", () => {
      const id = store().add(INPUT);
      const first = pending()[id].editedAt;
      store().queueChange(id, { kind: "save", editedAt: "2099-01-01T00:00:00.000Z" });
      store().settleChange(id, first);
      expect(pending()[id].editedAt).toBe("2099-01-01T00:00:00.000Z");
      store().settleChange(id, "2099-01-01T00:00:00.000Z");
      expect(pending()).toEqual({});
    });

    it("takes and drops projects from the server without keeping anything to send", () => {
      const id = store().add(INPUT);
      store().setIdentity(id, "p1", { agentId: "a1", token: "rimagent_fake" });
      store().opened(id);
      store().refuse(id, "No");
      useProjectsStore.setState({ sync: { pending: {}, refused: { [id]: "No" } } });
      const about = {
        name: "From elsewhere",
        places: {},
        links: [],
        editedAt: "2026-12-11T10:00:00.000Z",
      };
      store().takeRemote(id, about);
      store().takeRemote("new", { ...about, name: "New" });
      expect(store().projects[0]).toMatchObject({ about, local: { folder: "/home/me/relay" } });
      expect(store().projects[0].local.identities).toHaveProperty("p1");
      expect(store().projects[1]).toEqual(
        makeProject("new", "New", {}, {}, "2026-12-11T10:00:00.000Z"),
      );
      expect(store().sync).toEqual(EMPTY_SYNC);
      store().dropRemote(id);
      expect(store().projects.map((project) => project.id)).toEqual(["new"]);
      expect(store().lastOpenedId).toBeNull();
      expect(store().sync).toEqual(EMPTY_SYNC);
    });
  });

  describe("sealed under the account vault", () => {
    afterEach(() => lockVault());

    it("is empty while locked and has its projects back once unlocked", async () => {
      await unlockTestVault();
      const id = store().add(INPUT);
      store().opened(id);
      expect(readSealedItem("rim-projects")).toContain("RIM relay");

      await flushSealedStorage();
      lockVault();
      expect(store()).toMatchObject({ projects: [], lastOpenedId: null });

      await unlockTestVault();
      expect(store().projects.map((project) => project.id)).toEqual([id]);
      expect(store().lastOpenedId).toBe(id);
    });
  });
});

describe("migrateProjects", () => {
  it.each([undefined, null, 3, "text", [], {}, { projects: "no" }, { projects: {} }])(
    "reads %j as no projects",
    (persisted) => {
      expect(migrateProjects(persisted)).toEqual({
        projects: [],
        lastOpenedId: null,
        sync: EMPTY_SYNC,
      });
    },
  );

  it("keeps a well-formed project as it is", () => {
    const project = makeProject("a", "A", { w1: { all: true, channelIds: [] } });
    const state = {
      projects: [project],
      lastOpenedId: "a",
      sync: {
        pending: { a: { kind: "save" as const, editedAt: "2026-12-10T09:00:00.000Z" } },
        refused: { b: "A person keeps at most 100 projects" },
      },
    };
    expect(migrateProjects(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it("drops a project without an id, a time made or a name", () => {
    const { about, createdAt } = makeProject("a", "A", {});
    const projects = [
      null,
      7,
      { createdAt, about },
      { id: 1, createdAt, about },
      { id: "a", about },
      { id: "a", createdAt },
      { id: "a", createdAt, about: { ...about, name: " " } },
      { id: "a", createdAt, about: { ...about, name: 5 } },
    ];
    expect(migrateProjects({ projects, lastOpenedId: "a" })).toEqual({
      projects: [],
      lastOpenedId: null,
      sync: EMPTY_SYNC,
    });
  });

  it("reads every other field defensively", () => {
    const stored = {
      id: "a",
      createdAt: "2026-12-10T08:00:00.000Z",
      about: {
        name: "A",
        places: {
          good: { all: false, channelIds: ["c1"] },
          noAll: { channelIds: ["c1"] },
          textAll: { all: "true", channelIds: [] },
          noChannels: { all: true },
          badChannels: { all: false, channelIds: ["c1", 2] },
          nothing: null,
        },
        links: [
          { id: "l1", title: "Web", url: "https://example.org/a" },
          { id: "l2", title: "Plain", url: "http://example.org/" },
          { id: "l3", title: "Script", url: "javascript:alert(1)" },
          { id: "l4", title: "File", url: "file:///etc/passwd" },
          { id: "l5", title: "Not one", url: "example" },
          { id: "l6", url: "https://example.org/" },
          null,
        ],
      },
      local: { folder: 5, profileId: "", agentsRead: "true" },
    };
    const [project] = migrateProjects({ projects: [stored] }).projects;
    expect(project.about.places).toEqual({ good: { all: false, channelIds: ["c1"] } });
    expect(project.about.links.map((link) => link.id)).toEqual(["l1", "l2"]);
    expect(project.local).toEqual({
      folder: null,
      profileId: null,
      model: null,
      agentsRead: false,
      posting: { kind: "ask" },
      notes: [],
      identities: {},
      ownRimConnections: {},
      brief: null,
      briefPrompt: null,
      lastSeenBriefAt: null,
      teams: defaultTeams(),
    });
    const bare = { ...stored, about: { name: "A", places: [], links: {} }, local: undefined };
    expect(migrateProjects({ projects: [bare] }).projects).toEqual([makeProject("a", "A", {})]);
  });

  it("reads a project's model defensively", () => {
    const read = (model: unknown) =>
      migrateProjects({
        projects: [
          {
            id: "a",
            createdAt: "2026-12-10T08:00:00.000Z",
            about: { name: "A" },
            local: { model },
          },
        ],
      }).projects[0].local.model;
    expect(read({ configId: "model", value: "opus" })).toEqual({
      configId: "model",
      value: "opus",
    });
    expect(read({ configId: null, value: "m2" })).toEqual({ configId: null, value: "m2" });
    expect(read({ configId: 3, value: "opus" })).toBeNull();
    expect(read({ configId: "model", value: "" })).toBeNull();
    expect(read("opus")).toBeNull();
    expect(read(undefined)).toBeNull();
  });

  it("reads the identities and Claude Code findings defensively", () => {
    const stored = {
      id: "a",
      createdAt: "2026-12-10T08:00:00.000Z",
      about: { name: "A", places: {}, links: [] },
      local: {
        identities: {
          good: { agentId: "id-1", token: "rimagent_fake" },
          noToken: { agentId: "id-2" },
          emptyAgent: { agentId: "", token: "rimagent_fake" },
          numberToken: { agentId: "id-3", token: 5 },
          nothing: null,
        },
        ownRimConnections: {
          good: { names: ["rim", 4], readable: true },
          noReadable: { names: [] },
          noNames: { readable: false },
        },
      },
    };
    const [project] = migrateProjects({ projects: [stored] }).projects;
    expect(project.local.identities).toEqual({ good: { agentId: "id-1", token: "rimagent_fake" } });
    expect(project.local.ownRimConnections).toEqual({ good: { names: ["rim"], readable: true } });
  });

  it("gives a project stored without team settings the defaults", () => {
    const stored = {
      id: "a",
      createdAt: "2026-12-10T08:00:00.000Z",
      about: { name: "A", places: {}, links: [] },
      local: {},
    };
    const [project] = migrateProjects({ projects: [stored] }).projects;
    expect(project.local.teams).toEqual(defaultTeams());
  });

  it("reads a single stored team as the team with id team, and drops its lead identities", () => {
    const stored = {
      id: "a",
      createdAt: "2026-12-10T08:00:00.000Z",
      about: { name: "A", places: {}, links: [] },
      local: {
        team: {
          on: true,
          programs: { p1: { models: "any" }, bad: { models: 3 } },
          maxWorkers: 2,
          reportChannel: { workspaceId: "w1", channelId: "c1" },
        },
        leadIdentities: {
          p1: { agentId: "lead-1", token: "rimagent_lead" },
          noToken: { agentId: "lead-2" },
        },
      },
    };
    const [project] = migrateProjects({ projects: [stored] }).projects;
    expect(project.local.teams).toEqual({
      on: true,
      teams: [
        {
          id: "team",
          name: "Team",
          programs: { p1: { models: "any", defaultModel: null } },
          maxWorkers: 2,
          reportChannel: { workspaceId: "w1", channelId: "c1" },
          leadInstructions: "",
          workerInstructions: "",
        },
      ],
    });
    expect("leadIdentities" in project.local).toBe(false);
  });

  it("reads stored named teams, and drops their lead identities", () => {
    const stored = {
      id: "a",
      createdAt: "2026-12-10T08:00:00.000Z",
      about: { name: "A", places: {}, links: [] },
      local: {
        teams: { on: true, teams: [{ id: "t1", name: "Frontend" }] },
        team: { on: false, programs: {} },
        leadIdentities: {
          t1: {
            p1: { agentId: "lead-1", token: "rimagent_lead" },
            noToken: { agentId: "lead-2" },
          },
          t2: { p1: { agentId: "", token: "rimagent_lead" } },
          t3: "lead-3",
        },
      },
    };
    const [project] = migrateProjects({ projects: [stored] }).projects;
    expect(project.local.teams).toEqual({
      on: true,
      teams: [
        {
          id: "t1",
          name: "Frontend",
          programs: {},
          maxWorkers: 3,
          reportChannel: null,
          leadInstructions: "",
          workerInstructions: "",
        },
      ],
    });
    expect("leadIdentities" in project.local).toBe(false);
  });

  it("reads the notes defensively, the newest first and no more than the limit", () => {
    const note = (id: string, savedAt: string, fields: Record<string, unknown> = {}) => ({
      id,
      savedAt,
      editedAt: null,
      done: "Done",
      open: "",
      next: "",
      sessionKey: null,
      ...fields,
    });
    const stored = makeProject("a", "A", {});
    const notes = [
      note("old", "2026-12-01T10:00:00.000Z"),
      note("new", "2026-12-09T10:00:00.000Z", {
        sessionKey: "s1",
        editedAt: "2026-12-10T10:00:00.000Z",
      }),
      note("odd", "2026-12-05T10:00:00.000Z", { done: 5, open: "Open", next: null, editedAt: 3 }),
      note("empty", "2026-12-06T10:00:00.000Z", { done: " " }),
      note("long", "2026-12-04T10:00:00.000Z", { done: "y".repeat(NOTE_FIELD_LENGTH + 1) }),
      { savedAt: "2026-12-07T10:00:00.000Z", done: "No id" },
      { id: "noTime", done: "No time" },
      null,
      "text",
    ];
    const [project] = migrateProjects({
      projects: [{ ...stored, local: { ...stored.local, notes } }],
    }).projects;
    const read: HandoffNote[] = project.local.notes;
    expect(read.map((item) => item.id)).toEqual(["new", "odd", "long", "old"]);
    expect(read[0]).toMatchObject({ sessionKey: "s1", editedAt: "2026-12-10T10:00:00.000Z" });
    expect(read[1]).toEqual(
      note("odd", "2026-12-05T10:00:00.000Z", { done: "", open: "Open", next: "" }),
    );
    expect(read[2].done).toHaveLength(NOTE_FIELD_LENGTH);
    const many = Array.from({ length: PROJECT_NOTES_LIMIT + 3 }, (_, i) =>
      note(`n${i}`, `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`),
    );
    const [full] = migrateProjects({
      projects: [{ ...stored, local: { ...stored.local, notes: many } }],
    }).projects;
    expect(full.local.notes).toHaveLength(PROJECT_NOTES_LIMIT);
    expect(full.local.notes[0].id).toBe(`n${PROJECT_NOTES_LIMIT + 2}`);
  });

  it("reads the brief and its prompt defensively", () => {
    const stored = makeProject("a", "A", {});
    const read = (local: Record<string, unknown>) =>
      migrateProjects({ projects: [{ ...stored, local: { ...stored.local, ...local } }] })
        .projects[0].local;
    expect(read({ brief: BRIEF, briefPrompt: "Mine" })).toMatchObject({
      brief: BRIEF,
      briefPrompt: "Mine",
    });
    const odd = read({
      brief: {
        ...BRIEF,
        readyAt: 5,
        agentName: null,
        given: [BRIEF.given[0], { workspaceId: "w1", channelId: "c1" }, null],
        channels: -1,
        cut: "true",
        unreadable: 1.5,
      },
      briefPrompt: 7,
    });
    expect(odd.brief).toEqual({
      ...BRIEF,
      readyAt: null,
      agentName: "",
      channels: 0,
      unreadable: 0,
    });
    expect(odd.briefPrompt).toBeNull();
    for (const brief of [
      { ...BRIEF, text: " " },
      { ...BRIEF, askedAt: undefined },
      { ...BRIEF, sessionKey: 3 },
      "brief",
    ]) {
      expect(read({ brief }).brief).toBeNull();
    }
    expect(read({ brief: undefined, briefPrompt: undefined })).toMatchObject({
      brief: null,
      briefPrompt: null,
      lastSeenBriefAt: null,
    });
  });

  it("dates the synced part when it was made, unless a valid time is stored", () => {
    const stored = makeProject("a", "A", {});
    const read = (editedAt: unknown) =>
      migrateProjects({ projects: [{ ...stored, about: { ...stored.about, editedAt } }] })
        .projects[0].about.editedAt;
    expect(read("2026-12-11T09:00:00.000Z")).toBe("2026-12-11T09:00:00.000Z");
    for (const bad of [undefined, null, 5, "", "yesterday"]) {
      expect(read(bad), String(bad)).toBe(stored.createdAt);
    }
  });

  it("reads what waits to be sent and what was refused defensively", () => {
    const sync = {
      pending: {
        a: { kind: "save", editedAt: "2026-12-11T09:00:00.000Z" },
        b: { kind: "delete", editedAt: "2026-12-11T09:00:00.000Z" },
        c: { kind: "move", editedAt: "2026-12-11T09:00:00.000Z" },
        d: { kind: "save", editedAt: "soon" },
        e: { kind: "save" },
        f: null,
      },
      refused: { a: "Too long", b: 5, c: null },
    };
    expect(migrateProjects({ projects: [], sync }).sync).toEqual({
      pending: {
        a: { kind: "save", editedAt: "2026-12-11T09:00:00.000Z" },
        b: { kind: "delete", editedAt: "2026-12-11T09:00:00.000Z" },
      },
      refused: { a: "Too long" },
    });
    expect(migrateProjects({ projects: [], sync: "x" }).sync).toEqual(EMPTY_SYNC);
  });

  it("gives a project saved without notes none", () => {
    const { notes: _none, ...local } = makeProject("a", "A", {}).local;
    const stored = { ...makeProject("a", "A", {}), local };
    expect(migrateProjects({ projects: [stored] }).projects[0].local.notes).toEqual([]);
  });

  it("reads where agents post without asking strictly, within what they may read", () => {
    const places = { w1: { all: false, channelIds: ["c1", "c2"] } };
    const read = (posting: unknown, agentsRead = true) => {
      const project = makeProject("a", "A", places, { agentsRead });
      const stored = { ...project, local: { ...project.local, posting } };
      return migrateProjects({ projects: [stored] }).projects[0].local.posting;
    };
    const chosen = { kind: "chosen", channels: { w1: ["c1"] } };
    expect(read(chosen)).toEqual(chosen);
    expect(read({ kind: "all" })).toEqual({ kind: "all" });
    expect(read({ kind: "chosen", channels: { w1: ["c1", "c9"], w2: ["c1"] } })).toEqual(chosen);
    expect(read(chosen, false)).toEqual({ kind: "ask" });
    expect(read({ kind: "all" }, false)).toEqual({ kind: "ask" });
    for (const other of [undefined, null, true, "all", { kind: "every" }, { kind: "chosen" }]) {
      expect(read(other)).toEqual({ kind: "ask" });
    }
  });

  it("lets agents read only where that is exactly true", () => {
    const project = makeProject("a", "A", {}, { agentsRead: true });
    expect(migrateProjects({ projects: [project] }).projects[0].local.agentsRead).toBe(true);
  });
});

describe("readWebAddress", () => {
  it("takes http and https addresses only", () => {
    expect(readWebAddress(" https://example.org ")).toBe("https://example.org/");
    expect(readWebAddress("http://example.org/a")).toBe("http://example.org/a");
    for (const text of ["", "example.org", "mailto:a@example.org", "javascript:alert(1)"]) {
      expect(readWebAddress(text), text).toBeNull();
    }
  });
});
