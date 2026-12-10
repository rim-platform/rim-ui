import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const keystroke = vi.hoisted(() => ({ value: "Ctrl+Shift+P" as string | null }));
vi.mock("../../commands/hooks/useKeybindLabel", () => ({
  useKeybindLabel: () => keystroke.value,
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeMention, makeProject, serveProjects } from "../__fixtures__/projects";
import { useNewProjectStore } from "../state/useNewProjectStore";
import { useProjectMenuStore } from "../state/useProjectMenuStore";
import { useProjectsStore } from "../state/useProjectsStore";
import { ProjectMenuHost } from "./ProjectMenu";
import { ProjectPage } from "./ProjectPage";

const ALL = { all: true, channelIds: [] };

function show(anchor: HTMLElement | null = null) {
  renderWithProviders(<ProjectMenuHost />);
  act(() => useProjectMenuStore.getState().show(anchor));
  return userEvent.setup();
}

const field = () => screen.getByRole("combobox", { name: "Find a project" });
const names = () => screen.getAllByRole("option").map((o) => o.textContent);
const active = () =>
  document.getElementById(field().getAttribute("aria-activedescendant") ?? "")?.textContent;

describe("ProjectMenu", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock, {
      channels: { w1: [makeChannel("w1", "c1", "docs"), makeChannel("w1", "c2", "dev")] },
      mentions: { w1: [makeMention("n1", "w1", "c1"), makeMention("n2", "w1", "c2")] },
    });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    keystroke.value = "Ctrl+Shift+P";
    useProjectsStore.setState({
      projects: [
        makeProject("b", "beta site", {}),
        makeProject("a", "Relay", { w1: ALL }),
        makeProject("c", "Alpha bot", {}),
      ],
      lastOpenedId: null,
    });
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
    useNewProjectStore.setState({ open: false });
    useProjectMenuStore.setState({ open: false });
  });

  it("lists the projects by name, then All projects and New project…", () => {
    show();
    expect(screen.getByRole("listbox", { name: "Projects" })).toBeInTheDocument();
    expect(field()).toHaveAttribute("aria-expanded", "true");
    expect(field()).toHaveFocus();
    expect(names()).toEqual(["Alpha bot", "beta site", "Relay", "All projects", "New project…"]);
    expect(active()).toBe("Alpha bot");
  });

  it("selects the open project only, and shows its mentions", async () => {
    show();
    expect(screen.getByRole("option", { name: /Relay/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: /Alpha bot/ })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(await screen.findByText("2 mentions")).toBeInTheDocument();
  });

  it("filters as you type and makes the first match active", async () => {
    const user = show();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.type(field(), "B");
    expect(names()).toEqual(["Alpha bot", "beta site", "All projects", "New project…"]);
    expect(active()).toBe("Alpha bot");
    await user.type(field(), "e");
    expect(names()).toEqual(["beta site", "All projects", "New project…"]);
  });

  it("says when no project matches and keeps the two actions", async () => {
    const user = show();
    await user.type(field(), "zzz");
    expect(screen.getByText("No project matches.")).toBeInTheDocument();
    expect(names()).toEqual(["All projects", "New project…"]);
    expect(active()).toBe("All projects");
  });

  it("moves with the arrow keys, wrapping, and with Home and End", async () => {
    const user = show();
    await user.keyboard("{ArrowUp}");
    expect(active()).toBe("New project…");
    await user.keyboard("{ArrowUp}");
    expect(active()).toBe("All projects");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(active()).toBe("Alpha bot");
    await user.keyboard("{End}");
    expect(active()).toBe("New project…");
    await user.keyboard("{Home}");
    expect(active()).toBe("Alpha bot");
  });

  it("opens the active project on Enter and closes", async () => {
    const user = show();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "b" });
    expect(useProjectMenuStore.getState().open).toBe(false);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("opens the project by a click", async () => {
    const user = show();
    await user.click(screen.getByRole("option", { name: /beta site/ }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "b" });
  });

  it("opens the list with All projects", async () => {
    const user = show();
    await user.click(screen.getByRole("option", { name: "All projects" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "projects" });
    expect(useProjectMenuStore.getState().open).toBe(false);
  });

  it("opens the New project dialog with New project…, whatever is typed", async () => {
    const user = show();
    await user.type(field(), "zzz");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(useNewProjectStore.getState().open).toBe(true);
    expect(useProjectMenuStore.getState().open).toBe(false);
  });

  it("closes on Escape and gives focus back to what opened it", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const user = show(opener);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("gives focus back to where it was when no control opened it", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    const user = show();
    await user.keyboard("{Escape}");
    expect(before).toHaveFocus();
    before.remove();
  });

  it("closes on Tab and on a click outside", async () => {
    const user = show();
    await user.keyboard("{Tab}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    act(() => useProjectMenuStore.getState().show(null));
    await user.click(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("owns its Escape, so the app's close-panel key leaves it alone", () => {
    show();
    expect(field().closest("[data-owns-escape]")).not.toBeNull();
  });

  it("closes when another page opens", () => {
    show();
    act(() => useShellStore.getState().setMainSurface({ kind: "projects" }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("keeps a row active when projects go away while it is open", async () => {
    const user = show();
    await user.keyboard("{End}");
    act(() => useProjectsStore.setState({ projects: [] }));
    expect(active()).toContain("New project");
    await user.keyboard("{Enter}");
    expect(useNewProjectStore.getState().open).toBe(true);
  });

  it("makes the hovered row active", async () => {
    const user = show();
    await user.hover(screen.getByRole("option", { name: /Relay/ }));
    expect(active()).toContain("Relay");
  });

  it("shows the keystroke only when one is bound", () => {
    const { unmount } = renderWithProviders(<ProjectMenuHost />);
    act(() => useProjectMenuStore.getState().show(null));
    expect(screen.getByText("Ctrl Shift P")).toBeInTheDocument();
    act(() => useProjectMenuStore.getState().close());
    keystroke.value = null;
    act(() => useProjectMenuStore.getState().show(null));
    expect(screen.queryByText("Ctrl Shift P")).not.toBeInTheDocument();
    unmount();
  });

  it("opens from the project's name and lands on the other project's page from settings", async () => {
    useShellStore.getState().setMainSurface({ kind: "project", id: "a", page: "settings" });
    renderWithProviders(
      <>
        <ProjectPage id="a" page="settings" />
        <ProjectMenuHost />
      </>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Relay, switch project" }));
    await waitFor(() => expect(field()).toBeInTheDocument());
    await user.click(screen.getByRole("option", { name: /Alpha bot/ }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "project", id: "c" });
  });
});
