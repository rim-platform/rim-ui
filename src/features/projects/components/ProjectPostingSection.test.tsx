import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { renderWithProviders } from "../../../test/utils";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, makeProject, serveProjects } from "../__fixtures__/projects";
import { useProjectsStore, type Project } from "../state/useProjectsStore";
import { POSTING_NEEDS_READING, ProjectPostingSection } from "./ProjectPostingSection";

const PLACES = {
  w1: { all: false, channelIds: ["c1", "c2", "secret"] },
  w2: { all: true, channelIds: [] },
};

function Section() {
  const project = useProjectsStore((s) => s.projects[0]);
  return <ProjectPostingSection project={project} />;
}

function show(local: Partial<Project["local"]>, places: Project["about"]["places"] = PLACES) {
  useProjectsStore.setState({ projects: [makeProject("a", "Relay", places, local)] });
  renderWithProviders(<Section />);
  return userEvent.setup();
}

const posting = () => useProjectsStore.getState().projects[0].local.posting;

describe("ProjectPostingSection", () => {
  beforeEach(() => {
    requestMock.mockReset();
    serveProjects(requestMock, {
      channels: {
        w1: [
          makeChannel("w1", "c1", "dev"),
          makeChannel("w1", "c2", "leads", { isPrivate: true }),
          makeChannel("w1", "secret", "vault", { encryptedAt: "2026-12-01T00:00:00.000Z" }),
          makeChannel("w1", "c4", "elsewhere"),
        ],
        w2: [makeChannel("w2", "b1", "general")],
      },
    });
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
  });

  it("only says what is needed while the project's agents can read nothing", () => {
    show({ agentsRead: false });
    expect(screen.getByRole("heading", { name: "Posting without asking" })).toBeInTheDocument();
    expect(screen.getByText(POSTING_NEEDS_READING)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("says the same while the project has no channels", () => {
    show({ agentsRead: true }, {});
    expect(screen.getByText(POSTING_NEEDS_READING)).toBeInTheDocument();
  });

  it("offers the project's channels that aren't encrypted, and keeps the ones confirmed", async () => {
    const user = show({ agentsRead: true });
    await user.click(screen.getByRole("radio", { name: /in the channels I choose/ }));
    const alpha = await screen.findByRole("group", { name: "Alpha" });
    expect(within(alpha).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(alpha).getByRole("checkbox", { name: /leads private channel/ })).toBeVisible();
    expect(screen.queryByText(/vault|elsewhere/)).not.toBeInTheDocument();
    await user.click(
      within(screen.getByRole("group", { name: "Beta" })).getByRole("checkbox", {
        name: "#general",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(posting()).toEqual({ kind: "ask" });
    await user.click(screen.getByRole("button", { name: "Let them post" }));
    expect(posting()).toEqual({ kind: "chosen", channels: { w2: ["b1"] } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: /^Ask me before every message/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(posting()).toEqual({ kind: "ask" });
  });
});
