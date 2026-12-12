import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render as renderPlain, screen, waitFor, within } from "@testing-library/react";

import { renderWithProviders as render } from "../../../test/utils";
import { withLimits } from "../../../test/limits";
import {
  PipelineTriggerKindGql,
  ServerMemberRoleGql,
} from "../../../core/graphql/generated/schema-types";
import { useToastStore } from "../../../shared/toast";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { makeConversation } from "../../conversations/__fixtures__/conversations";
import type { Pipeline } from "../api/usePipelines";

const requestMock = vi.fn();

vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: {
    request: (...args: unknown[]) => requestMock(...args),
  },
}));

/** A registry entry with the fields the action picker reads. */
function command(id: string, title: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    title,
    category: "chat",
    executionTarget: "BACKEND",
    sensitivity: "SAFE",
    dangerous: false,
    ...fields,
  };
}

vi.mock("../../commands/api/useCommands", () => ({
  useCommands: () => ({
    data: [
      command("chat.pin", "Pin message"),
      command("chat.notify", "Notify"),
      command("chat.search_messages", "Search messages", { sensitivity: "SENSITIVE" }),
      command("chat.post_message", "Post message", { sensitivity: "MUTATING" }),
      command("chat.delete_message", "Delete message", { sensitivity: "RESTRICTED" }),
      command("member.kick", "Kick member", { dangerous: true }),
      command("state.get", "Read state", {
        arguments: [
          { name: "server_id", title: "Workspace", argumentType: "WORKSPACE_ID", required: true },
          { name: "key", title: "Key", argumentType: "STRING", required: true },
          {
            name: "scope",
            title: "Scope",
            argumentType: "STRING",
            required: false,
            allowedValues: ["server", "user"],
          },
        ],
      }),
      command("chat.describe_conversation", "Describe conversation", {
        arguments: [
          {
            name: "conversation_id",
            title: "Conversation",
            argumentType: "CONVERSATION_ID",
            required: true,
          },
        ],
      }),
      command("workspace.open_settings", "Open settings", { executionTarget: "DESKTOP_LOCAL" }),
    ],
  }),
}));

import { PipelineSettings } from "./PipelineSettings";

// --- request routing by operation name ---

type Handler = (vars: Record<string, unknown>) => unknown;
let handlers: Record<string, Handler>;

function operationName(doc: unknown): string {
  return /(?:query|mutation)\s+(\w+)/.exec(String(doc))?.[1] ?? "unknown";
}

function callsTo(op: string): Record<string, unknown>[] {
  return requestMock.mock.calls
    .filter(([doc]) => operationName(doc) === op)
    .map(([, vars]) => vars as Record<string, unknown>);
}

function toastTitles(): string[] {
  return useToastStore.getState().toasts.map((t) => t.title);
}

const basePipeline: Pipeline = {
  id: "p-1",
  serverId: "ws-1",
  name: "Escalate urgent",
  description: "Pin anything urgent",
  trigger: { kind: PipelineTriggerKindGql.NEW_MESSAGE, conversationId: null },
  filter: {
    conditions: [
      { conditionType: "MessageContains", pattern: "urgent", userId: null, conversationId: null },
    ],
  },
  actions: [{ actionType: "COMMAND", commandId: "chat.pin", args: { silent: true } }],
  enabled: true,
  cooldownSecs: 60,
  createdBy: "u-1",
  schemaVersion: 1,
  lastFiredAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const disabledPipeline: Pipeline = {
  ...basePipeline,
  id: "p-2",
  name: "Welcome",
  description: null,
  trigger: { kind: PipelineTriggerKindGql.MEMBER_JOINED, conversationId: null },
  filter: null,
  actions: [
    { actionType: "COMMAND", commandId: "chat.notify", args: null },
    { actionType: "COMMAND", commandId: "chat.pin", args: null },
  ],
  enabled: false,
  cooldownSecs: null,
};

beforeEach(() => {
  requestMock.mockReset();
  requestMock.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    const handler = handlers[operationName(doc)];
    if (!handler) throw new Error(`unexpected operation ${operationName(doc)}`);
    return Promise.resolve(handler(vars));
  });
  handlers = {
    Pipelines: () => ({ pipelines: [basePipeline, disabledPipeline] }),
    Channels: () => ({
      channels: {
        items: [
          makeConversation({ id: "conv-7", title: "ops" }),
          makeConversation({ id: "conv-8", title: "alerts" }),
        ],
        pageInfo: { hasNext: false, hasPrev: false },
      },
    }),
  };
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useToastStore.setState({ toasts: [] });
  // The viewer created both fixture pipelines unless a test says otherwise.
  useAuthStore.setState({ session: { userId: "u-1" } });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState({ session: null });
});

describe("PipelineSettings list states", () => {
  it("shows a loading state while pipelines load", () => {
    handlers.Pipelines = () => new Promise(() => {});
    render(<PipelineSettings />);
    expect(screen.getByText("Loading pipelines...")).toBeInTheDocument();
  });

  it("explains what a pipeline is", async () => {
    handlers.Pipelines = () => ({ pipelines: [] });
    render(<PipelineSettings />);
    expect(
      screen.getByText(
        /A pipeline runs commands when something happens in this workspace, as the person who created it/,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(/No pipelines yet/)).toBeInTheDocument();
  });

  it("shows the empty state when the workspace has no pipelines", async () => {
    handlers.Pipelines = () => ({ pipelines: [] });
    render(<PipelineSettings />);
    expect(await screen.findByText(/No pipelines yet/)).toBeInTheDocument();
  });

  it("shows an error instead of the empty state when loading fails", async () => {
    handlers.Pipelines = () => Promise.reject(new Error("network"));
    render(<PipelineSettings />);
    expect(await screen.findByText("Failed to load pipelines.")).toBeInTheDocument();
    expect(screen.queryByText(/No pipelines yet/)).not.toBeInTheDocument();
  });

  it("lists pipelines with status, trigger and action count", async () => {
    render(<PipelineSettings />);
    expect(await screen.findByText("Escalate urgent")).toBeInTheDocument();
    expect(screen.getByText("Pin anything urgent")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Trigger: New Message")).toBeInTheDocument();
    expect(screen.getByText("1 action")).toBeInTheDocument();

    expect(screen.getByText("Welcome")).toBeInTheDocument();
    expect(screen.getByText("Disabled")).toBeInTheDocument();
    expect(screen.getByText("Trigger: Member Joined")).toBeInTheDocument();
    expect(screen.getByText("2 actions")).toBeInTheDocument();
    expect(callsTo("Pipelines")).toEqual([{ serverId: "ws-1" }]);
  });
});

describe("PipelineSettings pipeline cap", () => {
  it.each([
    [5, "2 of 5 pipelines", false],
    [2, "2 of 2 pipelines. This instance allows 2 pipelines per workspace.", true],
  ])("counts the workspace's pipelines against a cap of %i", async (cap, note, full) => {
    renderPlain(<PipelineSettings />, { wrapper: withLimits({ pipelinesPerWorkspace: cap }) });
    await screen.findByText("Escalate urgent");
    expect(screen.getByTestId("limit-note")).toHaveTextContent(note);
    expect(screen.getByRole("button", { name: /new pipeline/i }).hasAttribute("disabled")).toBe(
      full,
    );
  });

  it("shows no count on a server without a pipeline cap", async () => {
    renderPlain(<PipelineSettings />, { wrapper: withLimits({}) });
    await screen.findByText("Escalate urgent");
    expect(screen.queryByTestId("limit-note")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new pipeline/i })).toBeEnabled();
  });
});

describe("PipelineSettings create flow", () => {
  async function openCreate() {
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getByText("New Pipeline"));
    expect(screen.getByText("Create Pipeline")).toBeInTheDocument();
  }

  it("disables Save until a name is entered", async () => {
    await openCreate();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("refuses to save without an action command", async () => {
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ping" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toastTitles()).toContain("Add at least one action with a command"));
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });

  async function pickCommand(id: string) {
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ping" } });
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), { target: { value: id } });
  }

  it("shows no argument box for a command with no fields", async () => {
    await openCreate();
    await pickCommand("chat.pin");
    expect(screen.queryByText("Arguments")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/key.*value/)).not.toBeInTheDocument();
  });

  it("blocks Save on a required argument the trigger cannot supply", async () => {
    await openCreate();
    await pickCommand("state.get");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toastTitles()).toContain("Fix the actions marked in red before saving."),
    );
    expect(screen.getByText("Key is required")).toBeInTheDocument();
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });

  it("takes a required conversation from a message trigger", async () => {
    handlers.CreatePipeline = () => ({ createPipeline: basePipeline });
    await openCreate();
    await pickCommand("chat.describe_conversation");
    expect(screen.getByText("From the trigger")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(callsTo("CreatePipeline")).toHaveLength(1));
    expect((callsTo("CreatePipeline")[0].input as { actions: unknown[] }).actions).toEqual([
      { commandId: "chat.describe_conversation", args: undefined },
    ]);
  });

  it("requires a conversation when the trigger has none", async () => {
    await openCreate();
    await pickCommand("chat.describe_conversation");
    fireEvent.change(screen.getByDisplayValue("New Message"), {
      target: { value: PipelineTriggerKindGql.MEMBER_JOINED },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toastTitles()).toContain("Fix the actions marked in red before saving."),
    );
    expect(screen.getByText("Conversation is required")).toBeInTheDocument();
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });

  it("saves the key and scope an action for state.get is given", async () => {
    handlers.CreatePipeline = () => ({ createPipeline: basePipeline });
    await openCreate();
    await pickCommand("state.get");
    fireEvent.change(screen.getByRole("combobox", { name: "Key" }), {
      target: { value: "deploy.count" },
    });
    fireEvent.change(screen.getByLabelText("Scope (optional)"), {
      target: { value: "user" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(callsTo("CreatePipeline")).toHaveLength(1));
    const input = callsTo("CreatePipeline")[0].input as { actions: unknown[] };
    expect(input.actions).toEqual([
      { commandId: "state.get", args: { key: "deploy.count", scope: "user" } },
    ]);
  });

  it("loads saved arguments into the fields and keeps what the fields cannot show", async () => {
    handlers.Pipelines = () => ({
      pipelines: [
        {
          ...basePipeline,
          actions: [
            {
              actionType: "COMMAND",
              commandId: "state.get",
              args: { key: "deploy.count", scope: "user", note: "old" },
            },
          ],
        },
      ],
    });
    handlers.UpdatePipeline = () => ({ updatePipeline: basePipeline });
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getAllByTitle("Edit pipeline")[0]);

    expect(await screen.findByRole("combobox", { name: "Key" })).toHaveValue("deploy.count");
    expect(screen.getByLabelText("Scope (optional)")).toHaveValue("user");
    expect(screen.getByText(/Saved arguments the form can't show/)).toHaveTextContent(
      '"note":"old"',
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(callsTo("UpdatePipeline")).toHaveLength(1));
    expect((callsTo("UpdatePipeline")[0].input as { actions: unknown[] }).actions).toEqual([
      { commandId: "state.get", args: { key: "deploy.count", scope: "user", note: "old" } },
    ]);
  });

  it("drops saved arguments the fields cannot show when they are removed", async () => {
    handlers.UpdatePipeline = () => ({ updatePipeline: basePipeline });
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getAllByTitle("Edit pipeline")[0]);

    expect(await screen.findByText(/Saved arguments the form can't show/)).toHaveTextContent(
      '"silent":true',
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByText(/Saved arguments the form can't show/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(callsTo("UpdatePipeline")).toHaveLength(1));
    expect((callsTo("UpdatePipeline")[0].input as { actions: unknown[] }).actions).toEqual([
      { commandId: "chat.pin", args: undefined },
    ]);
  });

  it("creates a pipeline with trigger, filter, actions and cooldown, then refreshes the list", async () => {
    handlers.CreatePipeline = () => ({ createPipeline: { ...basePipeline, id: "p-3" } });
    await openCreate();

    fireEvent.change(screen.getByPlaceholderText("My pipeline"), {
      target: { value: "  Triage  " },
    });
    fireEvent.change(screen.getByPlaceholderText("What does this pipeline do?"), {
      target: { value: "Route alerts" },
    });
    fireEvent.change(screen.getByDisplayValue("New Message"), {
      target: { value: PipelineTriggerKindGql.REACTIONS_UPDATED },
    });
    await screen.findByRole("option", { name: "#ops" });
    fireEvent.change(screen.getByLabelText("Scope to conversation"), {
      target: { value: "conv-7" },
    });
    fireEvent.click(screen.getByText("Add filter"));
    // The text condition says it never matches encrypted messages.
    expect(
      screen.getByText(/^Never matches messages in end-to-end encrypted DMs and groups/),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Pattern (e.g. urgent)"), {
      target: { value: "sev1" },
    });
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), {
      target: { value: "state.get" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Key" }), {
      target: { value: "deploy.count" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. 60"), { target: { value: "30" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByText("Pipelines");
    expect(callsTo("CreatePipeline")).toEqual([
      {
        input: {
          serverId: "ws-1",
          name: "Triage",
          description: "Route alerts",
          trigger: { kind: PipelineTriggerKindGql.REACTIONS_UPDATED, conversationId: "conv-7" },
          filter: {
            conditions: [
              {
                conditionType: "MessageContains",
                pattern: "sev1",
                userId: undefined,
                conversationId: undefined,
              },
            ],
          },
          actions: [{ commandId: "state.get", args: { key: "deploy.count" } }],
          cooldownSecs: 30,
        },
      },
    ]);
    // Invalidation refetches the list.
    await waitFor(() => expect(callsTo("Pipelines").length).toBeGreaterThanOrEqual(2));
  });

  it("offers the workspace's channels by name for the scope and the In conversation filter", async () => {
    handlers.CreatePipeline = () => ({ createPipeline: { ...basePipeline, id: "p-3" } });
    await openCreate();
    const scope = screen.getByLabelText("Scope to conversation");
    await within(scope).findByRole("option", { name: "#ops" });

    expect(
      within(scope)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Any conversation", "#alerts", "#ops"]);

    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ops" } });
    fireEvent.click(screen.getByText("Add filter"));
    fireEvent.change(screen.getByDisplayValue("Message contains pattern"), {
      target: { value: "ConversationIs" },
    });
    fireEvent.change(screen.getByLabelText("Conversation"), { target: { value: "conv-7" } });
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), {
      target: { value: "chat.notify" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByText("Pipelines");
    expect(callsTo("CreatePipeline")[0].input).toMatchObject({
      filter: { conditions: [{ conditionType: "ConversationIs", conversationId: "conv-7" }] },
    });
  });

  it("drops empty action rows and an invalid cooldown", async () => {
    handlers.CreatePipeline = () => ({ createPipeline: basePipeline });
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ping" } });
    fireEvent.click(screen.getByText("Add action"));
    const [first] = screen.getAllByPlaceholderText("Search commands...");
    fireEvent.change(first, { target: { value: "chat.pin" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. 60"), { target: { value: "-5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(callsTo("CreatePipeline")).toHaveLength(1));
    const input = callsTo("CreatePipeline")[0].input as Record<string, unknown>;
    expect(input.actions).toEqual([{ commandId: "chat.pin", args: undefined }]);
    expect(input.cooldownSecs).toBeUndefined();
    expect(input.filter).toBeUndefined();
  });

  it("keeps the editor open and reports a server error", async () => {
    handlers.CreatePipeline = () => Promise.reject(new Error("Name already taken"));
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ping" } });
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), {
      target: { value: "chat.pin" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toastTitles()).toContain("Name already taken"));
    expect(screen.getByText("Create Pipeline")).toBeInTheDocument();
  });

  it("returns to the list on Cancel without saving", async () => {
    await openCreate();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Escalate urgent")).toBeInTheDocument();
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });
});

describe("PipelineSettings action picker", () => {
  async function openCreate() {
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getByText("New Pipeline"));
  }

  it("offers only commands a firing pipeline runs, and says why", async () => {
    await openCreate();
    expect(screen.getByText(/Nobody is there to confirm a pipeline's actions/)).toBeInTheDocument();
    fireEvent.focus(screen.getByPlaceholderText("Search commands..."));

    for (const title of ["Pin message", "Notify", "Search messages"]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    for (const title of ["Post message", "Delete message", "Kick member", "Open settings"]) {
      expect(screen.queryByText(title)).not.toBeInTheDocument();
    }
  });

  it.each([
    ["chat.post_message", "This command needs a confirmation, so this action is skipped."],
    ["member.kick", "This command needs a confirmation, so this action is skipped."],
    ["workspace.open_settings", "This command only runs in the app, so this action fails."],
  ])("warns under an action on %s", async (commandId, warning) => {
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), {
      target: { value: commandId },
    });
    expect(screen.getByText(warning)).toBeInTheDocument();
  });

  it("shows no warning under an action that runs", async () => {
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("Search commands..."), {
      target: { value: "chat.pin" },
    });
    expect(screen.queryByText(/so this action/)).not.toBeInTheDocument();
  });

  it("marks an unknown action and does not save it", async () => {
    await openCreate();
    fireEvent.change(screen.getByPlaceholderText("My pipeline"), { target: { value: "Ping" } });
    const field = screen.getByPlaceholderText("Search commands...");
    fireEvent.change(field, { target: { value: "Post Message" } });
    fireEvent.blur(field);
    expect(screen.getByText("Unknown command: Post Message")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toastTitles()).toContain("Fix the actions marked in red before saving."),
    );
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });
});

describe("PipelineSettings edit, toggle and delete", () => {
  it("prefills the editor and sends an update keyed by pipeline id", async () => {
    handlers.UpdatePipeline = () => ({ updatePipeline: { ...basePipeline, name: "Escalate" } });
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getAllByTitle("Edit pipeline")[0]);

    expect(screen.getByText("Edit: Escalate urgent")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Pin anything urgent")).toBeInTheDocument();
    expect(screen.getByDisplayValue("urgent")).toBeInTheDocument();
    expect(screen.getByDisplayValue("chat.pin")).toBeInTheDocument();
    expect(screen.getByText(/Saved arguments the form can't show/)).toHaveTextContent(
      '{"silent":true}',
    );
    expect(screen.getByDisplayValue("60")).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue("Escalate urgent"), {
      target: { value: "Escalate" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByText("Pipelines");
    expect(callsTo("UpdatePipeline")).toEqual([
      {
        input: {
          pipelineId: "p-1",
          name: "Escalate",
          description: "Pin anything urgent",
          trigger: { kind: PipelineTriggerKindGql.NEW_MESSAGE, conversationId: undefined },
          filter: {
            conditions: [
              {
                conditionType: "MessageContains",
                pattern: "urgent",
                userId: undefined,
                conversationId: undefined,
              },
            ],
          },
          actions: [{ commandId: "chat.pin", args: { silent: true } }],
          cooldownSecs: 60,
        },
      },
    ]);
    expect(callsTo("CreatePipeline")).toHaveLength(0);
  });

  it("keeps a scoped conversation the viewer cannot see", async () => {
    handlers.Pipelines = () => ({
      pipelines: [
        { ...basePipeline, trigger: { ...basePipeline.trigger, conversationId: "conv-x" } },
      ],
    });
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getAllByTitle("Edit pipeline")[0]);

    const scope = screen.getByLabelText("Scope to conversation") as HTMLSelectElement;
    expect(scope.value).toBe("conv-x");
    expect(within(scope).getByRole("option", { selected: true })).toHaveTextContent(
      "A conversation you cannot see",
    );
  });

  it("removing a filter row sends no filter", async () => {
    handlers.UpdatePipeline = () => ({ updatePipeline: basePipeline });
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");
    fireEvent.click(screen.getAllByTitle("Edit pipeline")[0]);

    const filterRow = screen.getByDisplayValue("urgent").closest("div.flex.items-start");
    expect(filterRow).not.toBeNull();
    fireEvent.click(
      within(filterRow as HTMLElement)
        .getAllByRole("button")
        .at(-1)!,
    );
    expect(screen.getByText(/No filters/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(callsTo("UpdatePipeline")).toHaveLength(1));
    expect((callsTo("UpdatePipeline")[0].input as Record<string, unknown>).filter).toBeUndefined();
  });

  it("toggles a pipeline to the opposite state with app.toggle_pipeline", async () => {
    handlers.TogglePipeline = (vars) => ({
      togglePipeline: { ...basePipeline, enabled: vars.enabled },
    });
    // The command reads the workspace's pipelines from the app's cache.
    queryClient.setQueryData(queryKeys.pipelines("ws-1"), [basePipeline, disabledPipeline]);
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");

    fireEvent.click(screen.getByTitle("Disable pipeline"));
    await waitFor(() =>
      expect(callsTo("TogglePipeline")).toEqual([{ pipelineId: "p-1", enabled: false }]),
    );

    fireEvent.click(screen.getByTitle("Enable pipeline"));
    await waitFor(() =>
      expect(callsTo("TogglePipeline")[1]).toEqual({ pipelineId: "p-2", enabled: true }),
    );
    await waitFor(() => expect(toastTitles()).toContain('Pipeline "Welcome" turned on'));
    queryClient.clear();
  });

  it("deletes after confirmation and refreshes the list", async () => {
    handlers.DeletePipeline = () => ({ deletePipeline: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");

    fireEvent.click(screen.getAllByTitle("Delete pipeline")[0]);

    expect(window.confirm).toHaveBeenCalledWith(
      'Delete pipeline "Escalate urgent"? This cannot be undone.',
    );
    await waitFor(() => expect(callsTo("DeletePipeline")).toEqual([{ pipelineId: "p-1" }]));
    await waitFor(() => expect(callsTo("Pipelines").length).toBeGreaterThanOrEqual(2));
  });

  it("does nothing when deletion is not confirmed", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");

    fireEvent.click(screen.getAllByTitle("Delete pipeline")[0]);
    expect(callsTo("DeletePipeline")).toHaveLength(0);
  });

  it("reports a failed delete", async () => {
    handlers.DeletePipeline = () => Promise.reject(new Error("Forbidden"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PipelineSettings />);
    await screen.findByText("Escalate urgent");

    fireEvent.click(screen.getAllByTitle("Delete pipeline")[0]);
    await waitFor(() => expect(toastTitles()).toContain("Forbidden"));
  });
});

describe("PipelineSettings controls by role", () => {
  const mine: Pipeline = { ...basePipeline, id: "p-mine", name: "Mine", createdBy: "me" };
  const olivias: Pipeline = {
    ...basePipeline,
    id: "p-olivia",
    name: "Olivia's",
    createdBy: "u-olivia",
  };

  function serveAs(viewerRole: ServerMemberRoleGql) {
    useAuthStore.setState({ session: { userId: "me" } });
    handlers.Pipelines = () => ({ pipelines: [mine, olivias] });
    handlers.Server = () => ({ server: { id: "ws-1", name: "Acme", viewerRole } });
  }

  it("shows a member no toggle, edit or delete on someone else's pipeline, and all three on their own", async () => {
    serveAs(ServerMemberRoleGql.MEMBER);
    render(<PipelineSettings />);
    await screen.findByText("Olivia's");
    await waitFor(() => expect(callsTo("Server")).toHaveLength(1));

    expect(screen.getAllByTitle("Disable pipeline")).toHaveLength(1);
    expect(screen.getAllByTitle("Edit pipeline")).toHaveLength(1);
    expect(screen.getAllByTitle("Delete pipeline")).toHaveLength(1);
    const row = screen.getByText("Mine").closest("div.justify-between") as HTMLElement;
    expect(within(row).getByTitle("Edit pipeline")).toBeInTheDocument();
  });

  it("shows a moderator the controls on every pipeline", async () => {
    serveAs(ServerMemberRoleGql.MODERATOR);
    render(<PipelineSettings />);
    await screen.findByText("Olivia's");

    await waitFor(() => expect(screen.getAllByTitle("Disable pipeline")).toHaveLength(2));
    expect(screen.getAllByTitle("Edit pipeline")).toHaveLength(2);
    expect(screen.getAllByTitle("Delete pipeline")).toHaveLength(2);
  });
});
