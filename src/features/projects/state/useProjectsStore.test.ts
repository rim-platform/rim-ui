import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { lockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage, readSealedItem } from "../../../core/accountVault/sealedStorage";
import { unlockTestVault } from "../../../test/accountVault";
import { makeProject } from "../__fixtures__/projects";
import {
  migrateProjects,
  readWebAddress,
  useProjectsStore,
  type ProjectInput,
} from "./useProjectsStore";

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
    useProjectsStore.setState({ projects: [], lastOpenedId: null });
  });

  it("adds projects in the order they are made", () => {
    const first = store().add(INPUT);
    const second = store().add({ ...INPUT, name: "Another" });
    expect(store().projects.map((project) => project.id)).toEqual([first, second]);
    expect(store().projects[0]).toEqual({
      id: first,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
      about: { name: "RIM relay", places: INPUT.places, links: [] },
      local: { folder: "/home/me/relay", profileId: "p1", agentsRead: false },
    });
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
      expect(migrateProjects(persisted)).toEqual({ projects: [], lastOpenedId: null });
    },
  );

  it("keeps a well-formed project as it is", () => {
    const project = makeProject("a", "A", { w1: { all: true, channelIds: [] } });
    const state = { projects: [project], lastOpenedId: "a" };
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
    expect(project.local).toEqual({ folder: null, profileId: null, agentsRead: false });
    const bare = { ...stored, about: { name: "A", places: [], links: {} }, local: undefined };
    expect(migrateProjects({ projects: [bare] }).projects).toEqual([makeProject("a", "A", {})]);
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
