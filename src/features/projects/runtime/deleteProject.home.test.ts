import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../agents/acp/agentRunner", () => ({
  allowAgentProgram: vi.fn(() => Promise.resolve(true)),
  forgetAgentProgram: vi.fn(() => Promise.resolve()),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
const save = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../../home/api/homeLayoutApi", () => ({ saveHomeLayout: save }));

import type { HomeBox, HomeLayoutDoc } from "../../home/layout/homeLayout";
import { useHomeLayoutStore } from "../../home/state/useHomeLayoutStore";
import { makeProject } from "../__fixtures__/projects";
import { useProjectsStore } from "../state/useProjectsStore";
import { deleteProject } from "./projectIdentity";

const box = (id: string, kind: string, settings?: Record<string, unknown>): HomeBox =>
  settings ? { id, kind, width: "half", settings } : { id, kind, width: "half" };

const LAYOUT: HomeLayoutDoc = {
  version: 1,
  boxes: [
    box("waiting", "waiting"),
    box("project", "project", { projectId: "relay" }),
    box("project-2", "project", { projectId: "site" }),
    box("project-3", "project", { projectId: "relay" }),
    box("channel", "channel", { projectId: "relay" }),
  ],
};

describe("deleting a project", () => {
  beforeEach(() => {
    save.mockClear();
    useProjectsStore.setState({
      projects: [makeProject("relay", "Relay", {}), makeProject("site", "Site", {})],
      lastOpenedId: null,
    });
    useHomeLayoutStore.setState({
      copy: { layout: LAYOUT, editedAt: "2026-12-10T08:00:00.000Z" },
      pending: null,
    });
  });

  it("takes every box of that project off the saved layout and keeps the others", async () => {
    deleteProject("relay");
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [layout] = save.mock.calls[0] as unknown as [HomeLayoutDoc];
    expect(layout.boxes.map((item) => item.id)).toEqual(["waiting", "project-2", "channel"]);
  });

  it("builds on an edit still waiting to be sent", async () => {
    useHomeLayoutStore.setState({
      pending: {
        layout: { version: 1, boxes: [box("project", "project", { projectId: "relay" })] },
        editedAt: "2026-12-10T09:00:00.000Z",
      },
    });
    deleteProject("relay");
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    const [layout] = save.mock.calls[0] as unknown as [HomeLayoutDoc];
    expect(layout.boxes).toEqual([]);
  });

  it("saves nothing when no box shows the project or there is no layout", async () => {
    deleteProject("unused");
    useHomeLayoutStore.setState({ copy: null, pending: null });
    deleteProject("site");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(save).not.toHaveBeenCalled();
  });
});
