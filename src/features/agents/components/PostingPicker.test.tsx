import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentPosting } from "../runtime/posting";
import { PostingPicker, type PostingChoice } from "./PostingPicker";

const choice = (
  channelId: string,
  name: string,
  fields: Partial<PostingChoice> = {},
): PostingChoice => ({
  workspaceId: "w1",
  workspaceName: "Alpha",
  channelId,
  name,
  isPrivate: false,
  ...fields,
});
const CHOICES = [choice("c1", "dev"), choice("c2", "leads", { isPrivate: true })];
const DEV: AgentPosting = { kind: "chosen", channels: { w1: ["c1"] } };
const WARNING = "You will not see these messages before your team does";

const onSave = vi.fn<(posting: AgentPosting) => void>();

function show(posting: AgentPosting, props: Partial<Parameters<typeof PostingPicker>[0]> = {}) {
  const picker = (current: AgentPosting) => (
    <PostingPicker
      posting={current}
      choices={CHOICES}
      isPending={false}
      agentName={null}
      onSave={onSave}
      {...props}
    />
  );
  const view = render(picker(posting));
  return { user: userEvent.setup(), rerender: (next: AgentPosting) => view.rerender(picker(next)) };
}

const way = (name: RegExp) => screen.getByRole("radio", { name });
const save = () => screen.getByRole("button", { name: "Save" });
const cancel = () => screen.getByRole("button", { name: "Cancel" });

describe("PostingPicker", () => {
  beforeEach(() => onSave.mockReset());

  it("is a named group that starts from the setting, with nothing to save", () => {
    show({ kind: "ask" });
    expect(screen.getByRole("group", { name: "Posting without asking" })).toBeInTheDocument();
    expect(way(/^Ask me before every message/)).toBeChecked();
    expect(save()).toBeDisabled();
    expect(cancel()).toBeDisabled();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("asks before it lets them post in chosen channels, naming them and what can happen", async () => {
    const { user } = show({ kind: "ask" });
    await user.click(way(/in the channels I choose/));
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByText(/Workers always ask\.$/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "#dev" }));
    await user.click(screen.getByRole("checkbox", { name: "#leads private channel" }));
    await user.click(save());
    expect(onSave).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Let agents post without asking?" });
    expect(dialog).toHaveTextContent("They will post in #dev and #leads without asking you.");
    expect(dialog).toHaveTextContent(WARNING);
    expect(dialog).toHaveTextContent(/private channels and text meant to trick them/);
    await user.click(within(dialog).getByRole("button", { name: "Let them post" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      kind: "chosen",
      channels: { w1: ["c1", "c2"] },
    });
  });

  it("saves nothing when the question is cancelled, and keeps the draft", async () => {
    const { user } = show({ kind: "ask" });
    await user.click(way(/every channel they can read/));
    await user.click(save());
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "in every channel they can read without asking you, also in private channels and channels added later.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(way(/every channel they can read/)).toBeChecked();
  });

  it.each<[string, AgentPosting, RegExp]>([
    ["another channel", DEV, /in the channels I choose/],
    ["every channel", DEV, /every channel they can read/],
  ])("asks before adding %s", async (_what, posting, name) => {
    const { user } = show(posting);
    await user.click(way(name));
    const leads = screen.queryByRole("checkbox", { name: /leads/ });
    if (leads) await user.click(leads);
    await user.click(save());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves at once when they may post in fewer places", async () => {
    const { user } = show({ kind: "all" });
    await user.click(way(/in the channels I choose/));
    await user.click(screen.getByRole("checkbox", { name: "#dev" }));
    await user.click(save());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSave).toHaveBeenLastCalledWith(DEV);
    await user.click(way(/^Ask me before every message/));
    await user.click(save());
    expect(onSave).toHaveBeenLastCalledWith({ kind: "ask" });
  });

  it("goes back to the setting on Cancel, and when the setting changes elsewhere", async () => {
    const { user, rerender } = show(DEV);
    await user.click(way(/every channel they can read/));
    await user.click(cancel());
    expect(way(/in the channels I choose/)).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "#dev" })).toBeChecked();
    await user.click(way(/every channel they can read/));
    await user.click(save());
    rerender({ kind: "ask" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(way(/^Ask me before every message/)).toBeChecked();
  });

  it("groups the channels by workspace when there are several, and names it in the question", async () => {
    const { user } = show(
      { kind: "ask" },
      { choices: [...CHOICES, choice("c3", "dev", { workspaceId: "w2", workspaceName: "Beta" })] },
    );
    await user.click(way(/in the channels I choose/));
    const beta = screen.getByRole("group", { name: "Beta" });
    await user.click(within(beta).getByRole("checkbox", { name: "#dev" }));
    await user.click(save());
    expect(screen.getByRole("dialog")).toHaveTextContent("post in #dev in Beta without asking");
  });

  it("lists a chosen channel it can't name, so that it can be taken out", async () => {
    const { user } = show({ kind: "chosen", channels: { w1: ["c1", "gone"] } });
    await user.click(screen.getByRole("checkbox", { name: "A channel RIM can't name" }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledExactlyOnceWith(DEV);
  });

  it("filters a long list", async () => {
    const many = Array.from({ length: 12 }, (_, index) => choice(`n${index}`, `topic-${index}`));
    const { user } = show({ kind: "ask" }, { choices: many });
    await user.click(way(/in the channels I choose/));
    await user.type(screen.getByRole("searchbox", { name: "Filter channels" }), "topic-11");
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("speaks of one agent by name", async () => {
    const onCancel = vi.fn();
    const { user } = show({ kind: "ask" }, { agentName: "Claude Code", onCancel });
    await user.click(way(/every channel it can read/));
    expect(screen.queryByText(/Workers always ask/)).not.toBeInTheDocument();
    await user.click(save());
    const dialog = screen.getByRole("dialog", { name: "Let Claude Code post without asking?" });
    expect(within(dialog).getByRole("button", { name: "Let it post" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(cancel());
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
