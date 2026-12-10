import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { renderWithProviders } from "../../../test/utils";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeNote, makeProject, serveProjects } from "../__fixtures__/projects";
import { useProjectsStore, type HandoffNote } from "../state/useProjectsStore";
import { ProjectPage } from "./ProjectPage";

const LATEST = makeNote("n3", "2026-12-09T18:57:00.000Z", {
  done: "The cleanup job keeps live sessions.",
  next: "Reproduce it with two relays.\nThen ask Alice.",
});
const EARLIER = [
  makeNote("n2", "2026-12-05T10:00:00.000Z", { open: "#384 fails" }),
  makeNote("n1", "2026-12-01T10:00:00.000Z", { done: "Started" }),
];

function show(notes: HandoffNote[]) {
  serveProjects(requestMock);
  const project = makeProject("a", "Relay", {}, { notes });
  useProjectsStore.setState({ projects: [project], lastOpenedId: null });
  renderWithProviders(<ProjectPage id="a" />);
  return userEvent.setup();
}

const section = () => screen.getByRole("region", { name: "Where you stopped" });
const notes = () => useProjectsStore.getState().projects[0].local.notes;

describe("the handoff note on a project's page", () => {
  beforeEach(() => {
    requestMock.mockReset();
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    useUnreadStore.setState({ counts: {}, spaceOf: {} });
    useShellStore.getState().reset();
    useShellStore.getState().setMainSurface({ kind: "project", id: "a" });
  });

  it("shows the newest note's filled fields under You stopped here", () => {
    show([LATEST, ...EARLIER]);
    const note = section();
    expect(within(note).getByText("You stopped here")).toHaveClass("text-rim-warm");
    const terms = within(note)
      .getAllByRole("term")
      .map((term) => term.textContent);
    expect(terms).toEqual(["Done", "Next"]);
    expect(within(note).getByText(/Reproduce it with two relays/u)).toHaveTextContent(
      "Reproduce it with two relays. Then ask Alice.",
    );
    expect(within(note).getByText(/Reproduce it/u)).toHaveClass("whitespace-pre-wrap");
    expect(note.querySelector("time")).toHaveAttribute("datetime", LATEST.savedAt);
    expect(within(note).getByRole("button", { name: "Earlier notes (2)" })).toBeInTheDocument();
  });

  it("lists the earlier notes, newest first, to read", async () => {
    const user = show([LATEST, ...EARLIER]);
    await user.click(within(section()).getByRole("button", { name: "Earlier notes (2)" }));
    const dialog = screen.getByRole("dialog", { name: "Earlier notes" });
    const items = within(within(dialog).getByRole("list", { name: "Earlier notes" })).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining("Open#384 fails"),
      expect.stringContaining("DoneStarted"),
    ]);
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers no earlier notes when there is only one", () => {
    show([LATEST]);
    expect(within(section()).queryByRole("button", { name: /Earlier notes/u })).toBeNull();
  });

  it("edits the note, keeping its time", async () => {
    const user = show([LATEST, ...EARLIER]);
    await user.click(within(section()).getByRole("button", { name: "Edit note" }));
    const dialog = screen.getByRole("dialog", { name: "Edit the handoff note" });
    const open = within(dialog).getByRole("textbox", { name: "Open" });
    expect(within(dialog).getByRole("textbox", { name: "Done" })).toHaveValue(LATEST.done);
    await user.type(open, "Flaky on CI");
    await user.click(within(dialog).getByRole("button", { name: "Save note" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notes()).toHaveLength(3);
    expect(notes()[0]).toMatchObject({ id: "n3", savedAt: LATEST.savedAt, open: "Flaky on CI" });
    expect(notes()[0].editedAt).not.toBeNull();
    expect(
      within(section())
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["Done", "Open", "Next"]);
  });

  it("writes the first note without an agent, Save waiting for some text", async () => {
    const user = show([]);
    expect(within(section()).getByText("No handoff note yet.")).toBeInTheDocument();
    expect(within(section()).queryByText("You stopped here")).toBeNull();
    await user.click(within(section()).getByRole("button", { name: "Write a note" }));
    const dialog = screen.getByRole("dialog", { name: "Write a handoff note" });
    const save = within(dialog).getByRole("button", { name: "Save note" });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox", { name: "Next" }), "  ");
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox", { name: "Next" }), "Ship it");
    await user.click(save);
    expect(notes()).toEqual([
      expect.objectContaining({ next: "Ship it", done: "", open: "", sessionKey: null }),
    ]);
    expect(within(section()).getByText("You stopped here")).toBeInTheDocument();
  });

  it("writes a new note over an existing one, keeping the old one as earlier", async () => {
    const user = show([LATEST]);
    await user.click(within(section()).getByRole("button", { name: "Write a new note" }));
    const dialog = screen.getByRole("dialog", { name: "Write a handoff note" });
    expect(within(dialog).getByRole("textbox", { name: "Done" })).toHaveValue("");
    await user.type(within(dialog).getByRole("textbox", { name: "Done" }), "Merged it");
    await user.click(within(dialog).getByRole("button", { name: "Save note" }));
    expect(notes()).toHaveLength(2);
    expect(notes()[0]).toMatchObject({ done: "Merged it", sessionKey: null });
    expect(notes()[1]).toEqual(LATEST);
    expect(
      within(section()).getByRole("button", { name: "Earlier notes (1)" }),
    ).toBeInTheDocument();
  });

  it("keeps the old note when the edit is discarded", async () => {
    const user = show([LATEST]);
    await user.click(within(section()).getByRole("button", { name: "Edit note" }));
    const dialog = screen.getByRole("dialog", { name: "Edit the handoff note" });
    await user.clear(within(dialog).getByRole("textbox", { name: "Done" }));
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notes()).toEqual([LATEST]);
  });
});
