import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn());
vi.mock("../../commands/runtime/runFromClick", () => ({ runCommandFromClick: run }));
vi.mock("../../../core/graphql/client", () => ({ graphqlClient: { request: vi.fn() } }));

import { renderWithProviders } from "../../../test/utils";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { BoxSettingsDialog } from "./BoxSettingsDialog";

function open(onSave = vi.fn(), onClose = vi.fn(), initial?: unknown) {
  renderWithProviders(
    <BoxSettingsDialog
      kind="project"
      title="Add a box: Project"
      initial={initial}
      adding
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { onSave, onClose };
}

describe("Project box settings", () => {
  beforeEach(() => run.mockReset());

  it("asks which project and saves only its id", async () => {
    useProjectsStore.setState({
      projects: [makeProject("p1", "Relay", {}), makeProject("p2", "Site", {})],
    });
    const { onSave } = open();
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Project" }), "Site");
    await userEvent.click(add);
    expect(onSave).toHaveBeenCalledWith({ projectId: "p2" });
  });

  it("offers New project when this device has none", async () => {
    useProjectsStore.setState({ projects: [] });
    const { onClose } = open();
    expect(screen.getByText("You have no projects on this device.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New project…" }));
    expect(onClose).toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith("workspace.new_project");
  });

  it("asks again when the saved project is not on this device", () => {
    useProjectsStore.setState({ projects: [makeProject("p1", "Relay", {})] });
    open(vi.fn(), vi.fn(), { projectId: "gone" });
    expect(screen.getByText(/isn't on this device/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });
});
