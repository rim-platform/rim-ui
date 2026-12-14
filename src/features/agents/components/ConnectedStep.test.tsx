import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const copied = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock("../../../shared/ui/contextMenu/menuActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../shared/ui/contextMenu/menuActions")>()),
  copyToClipboard: copied,
}));

import { TOOL_SETUPS } from "../runtime/connectSnippets";
import { ConnectedStep, TOKEN_WARNING } from "./ConnectedStep";

const ADDRESS = "http://127.0.0.1:47999/mcp";
const TOKEN = "rimagent_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";

function show(toolId?: string) {
  render(<ConnectedStep name="Codex" token={TOKEN} address={ADDRESS} toolId={toolId} />);
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("ConnectedStep", () => {
  it("shows the address and the warning about the token", () => {
    show();
    expect(screen.getByLabelText("Address")).toHaveTextContent(ADDRESS);
    expect(screen.getByRole("note")).toHaveTextContent(TOKEN_WARNING);
    expect(TOKEN_WARNING).toBe(
      "The token is saved in that tool's settings file. Any program running as you can read it. RIM won't show it again. If you lose it, disconnect this agent and connect again.",
    );
  });

  it("hides the token until Show, everywhere it appears", async () => {
    const user = userEvent.setup();
    const { container } = render(<ConnectedStep name="Codex" token={TOKEN} address={ADDRESS} />);
    expect(container).not.toHaveTextContent(TOKEN);

    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByLabelText("Token")).toHaveTextContent(TOKEN);
    expect(screen.getByLabelText("Claude Code setup")).toHaveTextContent(TOKEN);

    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(container).not.toHaveTextContent(TOKEN);
    await user.click(screen.getByRole("button", { name: "Copy token" }));
    expect(copied).toHaveBeenCalledWith(TOKEN);
  });

  it("opens the chosen tool's setup first", () => {
    show("cursor");
    expect(screen.getByRole("tab", { name: "Cursor" })).toHaveAttribute("aria-selected", "true");
  });

  it("gives every tool a snippet with the token and the address", async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Claude Code",
      "Codex",
      "opencode",
      "Gemini CLI",
      "Copilot CLI",
      "Cursor",
      "VS Code",
      "Generic",
    ]);
    for (const setup of TOOL_SETUPS) {
      await user.click(screen.getByRole("tab", { name: setup.label }));
      expect(screen.getByRole("tabpanel")).toHaveTextContent(setup.where);
      await user.click(screen.getByRole("button", { name: `Copy ${setup.label} setup` }));
      const snippet = copied.mock.calls.at(-1)![0];
      expect(snippet, setup.id).toBe(setup.snippet(ADDRESS, TOKEN));
      expect(snippet, setup.id).toContain(`Bearer ${TOKEN}`);
      expect(snippet, setup.id).toContain(ADDRESS);
    }
  });

  it("writes each tool's own format", () => {
    const snippet = (id: string) =>
      TOOL_SETUPS.find((setup) => setup.id === id)!.snippet(ADDRESS, "rimagent_T");
    expect(snippet("claude-code")).toBe(
      `claude mcp add --transport http --scope user rim ${ADDRESS} --header "Authorization: Bearer rimagent_T"`,
    );
    expect(snippet("codex")).toBe(
      `[mcp_servers.rim]\nurl = "${ADDRESS}"\nhttp_headers = { Authorization = "Bearer rimagent_T" }`,
    );
    const headers = { Authorization: "Bearer rimagent_T" };
    expect(JSON.parse(snippet("opencode"))).toEqual({
      $schema: "https://opencode.ai/config.json",
      mcp: { rim: { type: "remote", url: ADDRESS, enabled: true, headers } },
    });
    expect(JSON.parse(snippet("gemini-cli"))).toEqual({
      mcpServers: { rim: { httpUrl: ADDRESS, headers } },
    });
    expect(JSON.parse(snippet("copilot-cli"))).toEqual({
      mcpServers: { rim: { type: "http", url: ADDRESS, headers, tools: ["*"] } },
    });
    expect(JSON.parse(snippet("cursor"))).toEqual({
      mcpServers: { rim: { url: ADDRESS, headers } },
    });
    expect(JSON.parse(snippet("vscode"))).toEqual({
      servers: { rim: { type: "http", url: ADDRESS, headers } },
    });
    expect(snippet("generic")).toBe(`${ADDRESS}\nAuthorization: Bearer rimagent_T`);
  });

  it("moves between tools with the arrow keys", async () => {
    const user = userEvent.setup();
    show();
    screen.getByRole("tab", { name: "Claude Code" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Codex" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Generic" })).toHaveAttribute("aria-selected", "true");
  });
});
