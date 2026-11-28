import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";

import { MessagePostedVia } from "../../../core/graphql/generated/schema-types";
import { renderWithProviders as render } from "../../../test/utils";
import type { DisplayDensity } from "../../../shell/state/useShellStore";
import { MessageItem } from "./MessageItem";
import type { MessageItemHandlers } from "./MessageItem";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: () => new Promise(() => {}) },
}));

const handlers: MessageItemHandlers = {
  onOpenThread: vi.fn(),
  onToggleReaction: vi.fn(),
  onContextMenu: vi.fn(),
};

const LABEL = "Sent by an agent, approved by Ada.";

function row(
  postedVia: MessagePostedVia | null | undefined,
  options: { displayDensity?: DisplayDensity; continuation?: boolean; isDeleted?: boolean } = {},
) {
  return (
    <MessageItem
      view={{
        message: {
          id: "m1",
          text: "Deploy is green",
          authorId: "u-1",
          sentAt: "2026-11-28T12:00:00Z",
          reactions: [],
          postedVia,
          isDeleted: options.isDeleted,
        },
        author: { name: "Ada", isCurrentUser: false },
        displayDensity: options.displayDensity ?? "comfortable",
        isGrouped: options.continuation,
        isFirstInGroup: !options.continuation,
      }}
      handlers={handlers}
    />
  );
}

describe("MessageItem agent mark", () => {
  it.each(["comfortable", "compact", "ultra-compact"] as const)(
    "marks a message an agent posted in the %s layout",
    (displayDensity) => {
      render(row(MessagePostedVia.AGENT, { displayDensity }));
      expect(screen.getByRole("img", { name: LABEL })).toBeInTheDocument();
    },
  );

  it.each(["comfortable", "compact", "ultra-compact"] as const)(
    "marks a grouped continuation row without a header in the %s layout",
    (displayDensity) => {
      render(row(MessagePostedVia.AGENT, { displayDensity, continuation: true }));
      expect(screen.getByRole("img", { name: LABEL })).toBeInTheDocument();
    },
  );

  it.each([null, undefined])("does not mark a message whose postedVia is %s", (postedVia) => {
    render(row(postedVia));
    expect(screen.queryByRole("img", { name: LABEL })).not.toBeInTheDocument();
  });

  it("does not mark a deleted message", () => {
    render(row(MessagePostedVia.AGENT, { isDeleted: true }));
    expect(screen.queryByRole("img", { name: LABEL })).not.toBeInTheDocument();
  });
});
