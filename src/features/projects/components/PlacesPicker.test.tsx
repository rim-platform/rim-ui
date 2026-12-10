import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { renderWithProviders } from "../../../test/utils";
import { callsTo } from "../../conversations/__fixtures__/conversations";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { makeChannel, serveProjects } from "../__fixtures__/projects";
import type { ProjectPlaces } from "../state/useProjectsStore";
import { PlacesPicker } from "./PlacesPicker";

let chosen: ProjectPlaces;

function Picker({ initial }: { initial: ProjectPlaces }) {
  const [places, setPlaces] = useState(initial);
  return (
    <PlacesPicker
      places={places}
      onChange={(next) => {
        chosen = next;
        setPlaces(next);
      }}
    />
  );
}

function show(initial: ProjectPlaces = {}) {
  chosen = initial;
  renderWithProviders(<Picker initial={initial} />);
  return userEvent.setup();
}

const box = (name: string | RegExp) => screen.findByRole("checkbox", { name });
const disclosure = (name: string) => screen.findByRole("button", { name: `Channels in ${name}` });

describe("PlacesPicker", () => {
  beforeEach(() => {
    requestMock.mockReset();
    useRelayStore.setState({ info: null, spaces: {}, origins: {}, forked: [] });
    serveProjects(requestMock, {
      channels: { w1: [makeChannel("w1", "c1", "docs"), makeChannel("w1", "c2", "dev")] },
    });
  });

  it("loads a workspace's channels when it is opened, and picks single ones", async () => {
    const user = show();
    const open = await disclosure("Alpha");
    expect(callsTo(requestMock, "query Channels")).toEqual([]);
    expect(open).toHaveAttribute("aria-expanded", "false");
    await user.click(open);
    await user.click(await box("#docs"));
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(chosen).toEqual({ w1: { all: false, channelIds: ["c1"] } });
    expect(screen.getByText("1 channel")).toBeInTheDocument();
    await user.click(await box("#docs"));
    expect(chosen).toEqual({});
  });

  it("ticks and disables the channels of a whole workspace", async () => {
    const user = show({ w1: { all: false, channelIds: ["c2"] } });
    expect(await box("#dev")).toBeChecked();
    await user.click(await box("Alpha"));
    expect(chosen).toEqual({ w1: { all: true, channelIds: [] } });
    expect(screen.getByText("whole workspace")).toBeInTheDocument();
    for (const name of ["#docs", "#dev"]) {
      expect(await box(name)).toBeChecked();
      expect(await box(name)).toBeDisabled();
    }
    await user.click(await box("Alpha"));
    expect(chosen).toEqual({});
    expect(await box("#dev")).toBeEnabled();
  });

  it("marks a workspace on another server, and only that one", async () => {
    useRelayStore.setState({
      spaces: {
        r1: { account: "a", spaceId: "r1", hostServerId: "h", kind: "workspace", name: "Far" },
      },
    });
    show();
    const note = "on another server, agents can't read it";
    const far = (await box(/^Far/u)).closest("li")!;
    expect(within(far).getByText(note)).toBeInTheDocument();
    expect(screen.getAllByText(note)).toHaveLength(1);
  });

  it("lists a channel that is gone until it is unticked", async () => {
    const user = show({ w1: { all: false, channelIds: ["gone", "c1"] } });
    const gone = await box("A channel you can't see any more");
    expect(gone).toBeChecked();
    await user.click(gone);
    expect(chosen).toEqual({ w1: { all: false, channelIds: ["c1"] } });
    expect(screen.queryByText("A channel you can't see any more")).not.toBeInTheDocument();
  });

  it("lists a workspace that is gone until it is unticked", async () => {
    const user = show({ left: { all: true, channelIds: [] } });
    await user.click(await box("A workspace you can't see any more"));
    expect(chosen).toEqual({});
  });

  it("offers no encrypted channel", async () => {
    serveProjects(requestMock, {
      channels: {
        w1: [
          makeChannel("w1", "c1", "docs"),
          makeChannel("w1", "c3", "sealed", { encryptedAt: "2026-12-01T00:00:00Z" }),
        ],
      },
    });
    const user = show();
    await user.click(await disclosure("Alpha"));
    await box("#docs");
    expect(screen.queryByRole("checkbox", { name: "#sealed" })).not.toBeInTheDocument();
  });

  it("shows eight channels, the picked ones first, and the rest on request", async () => {
    const channels = Array.from({ length: 11 }, (_, i) => makeChannel("w1", `n${i}`, `n${i}`));
    serveProjects(requestMock, { channels: { w1: channels } });
    const user = show({ w1: { all: false, channelIds: ["n10"] } });
    const list = await screen.findByRole("group", { name: "Channels in Alpha" });
    expect(await within(list).findAllByRole("checkbox")).toHaveLength(8);
    expect(within(list).getAllByRole("checkbox")[0]).toHaveAccessibleName("#n10");
    await user.click(within(list).getByRole("button", { name: "Show 3 more" }));
    expect(within(list).getAllByRole("checkbox")).toHaveLength(11);
  });

  it("says when the channels did not load, and tries again", async () => {
    serveProjects(requestMock, { channels: { w1: new Error("down") } });
    const user = show();
    await user.click(await disclosure("Alpha"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load this workspace's channels",
    );
    serveProjects(requestMock, { channels: { w1: [makeChannel("w1", "c1", "docs")] } });
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await box("#docs")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
