import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const platform = vi.hoisted(() => ({ current: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
const ipc = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  connectGithub: vi.fn(),
  checkGithub: vi.fn(),
  disconnectGithub: vi.fn(),
  claudeRoutines: vi.fn(),
  saveClaudeRoutine: vi.fn(),
  removeClaudeRoutine: vi.fn(),
}));
vi.mock("./cloudAgentsIpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./cloudAgentsIpc")>()),
  ...ipc,
}));
const polling = vi.hoisted(() => ({ resumeCloudTaskPolling: vi.fn() }));
vi.mock("./useCloudTaskPolling", () => polling);

import { CloudAgentError, CLOUD_DESKTOP_ONLY } from "./cloudAgentsIpc";
import { CloudAgentsSection } from "./CloudAgentsSection";
import { TRIGGER_URL_ERROR } from "./cloudPrompt";

const URL = "https://api.anthropic.com/v1/claude_code/routines/trig_abc/fire";

beforeEach(() => {
  platform.current = "desktop";
  ipc.githubAccount.mockResolvedValue(null);
  ipc.claudeRoutines.mockResolvedValue([]);
  ipc.disconnectGithub.mockResolvedValue(undefined);
  ipc.removeClaudeRoutine.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
});

function copilotRow() {
  return screen.getByText("GitHub Copilot").closest("li")!;
}

describe("CloudAgentsSection", () => {
  it("says it needs the desktop app on the web", () => {
    platform.current = "web";
    render(<CloudAgentsSection />);
    expect(screen.getByRole("heading", { name: "Cloud agents" })).toBeInTheDocument();
    expect(screen.getByText(CLOUD_DESKTOP_ONLY)).toBeInTheDocument();
    expect(ipc.githubAccount).not.toHaveBeenCalled();
  });

  it("shows Copilot connected, and checks it", async () => {
    ipc.githubAccount.mockResolvedValue({ login: "kuba-dev" });
    ipc.checkGithub.mockResolvedValue({ login: "kuba-dev" });
    render(<CloudAgentsSection />);
    expect(await screen.findByText("Connected as kuba-dev")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Cloud agents" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("· checked just now")).toBeInTheDocument();
  });

  it("shows why a check failed under the row", async () => {
    ipc.githubAccount.mockResolvedValue({ login: "kuba-dev" });
    ipc.checkGithub.mockRejectedValue(new CloudAgentError({ kind: "network", message: "offline" }));
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Check" }));
    expect(await within(copilotRow()).findByRole("alert")).toHaveTextContent("offline");
  });

  it("connects Copilot with a token, clearing the field", async () => {
    ipc.connectGithub.mockResolvedValue({ login: "kuba-dev" });
    render(<CloudAgentsSection />);
    expect(
      await screen.findByText(
        "Copilot's cloud agent works on your repositories and can open pull requests.",
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Connect…" }));
    const dialog = screen.getByRole("dialog", { name: "Connect GitHub Copilot" });
    expect(
      within(dialog).getByRole("link", { name: /Create a fine-grained token/ }),
    ).toHaveAttribute("href", "https://github.com/settings/personal-access-tokens/new");
    const field = within(dialog).getByLabelText("GitHub token");
    expect(field).toHaveAttribute("type", "password");
    await userEvent.type(field, "github_pat_0123456789abcdef");
    await userEvent.click(within(dialog).getByRole("button", { name: "Check and save" }));
    expect(ipc.connectGithub).toHaveBeenCalledWith("github_pat_0123456789abcdef");
    expect(await screen.findByText("Connected as kuba-dev")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(polling.resumeCloudTaskPolling).toHaveBeenCalled();
  });

  it("says GitHub didn't accept a token, and keeps the dialog", async () => {
    ipc.connectGithub.mockRejectedValue(new CloudAgentError({ kind: "token_rejected" }));
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Connect…" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("GitHub token"), "github_pat_bad_token_000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Check and save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "GitHub didn't accept this token.",
    );
    expect(within(dialog).getByLabelText("GitHub token")).toHaveValue("");
    expect(polling.resumeCloudTaskPolling).not.toHaveBeenCalled();
  });

  it("removes the GitHub token after a confirmation", async () => {
    ipc.githubAccount.mockResolvedValue({ login: "kuba-dev" });
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove the GitHub token" }));
    const dialog = screen.getByRole("dialog", { name: "Remove the GitHub token?" });
    expect(dialog).toHaveTextContent(
      "RIM forgets the token on this computer. Tasks already started keep running on GitHub.",
    );
    expect(ipc.disconnectGithub).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(ipc.disconnectGithub).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Connect…" })).toBeInTheDocument();
  });

  it("adds a routine after checking its URL", async () => {
    ipc.saveClaudeRoutine.mockResolvedValue({ id: "trig_abc", name: "Fix bugs", repos: "rim-ui" });
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Add a routine…" }));
    const dialog = screen.getByRole("dialog", { name: "Add a Claude Code routine" });
    const save = within(dialog).getByRole("button", { name: "Save" });
    await userEvent.type(within(dialog).getByLabelText("Name in RIM"), "Fix bugs");
    await userEvent.type(
      within(dialog).getByLabelText("Repositories (shown only to you, as a reminder)"),
      "rim-ui",
    );
    await userEvent.type(within(dialog).getByLabelText("Trigger URL"), "https://example.com/x");
    await userEvent.type(within(dialog).getByLabelText("Token"), "sk-ant-oat01-secret-000");
    expect(within(dialog).getByText(TRIGGER_URL_ERROR)).toBeInTheDocument();
    expect(save).toBeDisabled();
    await userEvent.clear(within(dialog).getByLabelText("Trigger URL"));
    await userEvent.type(within(dialog).getByLabelText("Trigger URL"), URL);
    expect(within(dialog).queryByText(TRIGGER_URL_ERROR)).not.toBeInTheDocument();
    ipc.claudeRoutines.mockResolvedValue([{ id: "trig_abc", name: "Fix bugs", repos: "rim-ui" }]);
    await userEvent.click(save);
    expect(ipc.saveClaudeRoutine).toHaveBeenCalledWith({
      id: null,
      name: "Fix bugs",
      repos: "rim-ui",
      url: URL,
      token: "sk-ant-oat01-secret-000",
    });
    const list = await screen.findByRole("list", { name: "Claude Code routines" });
    expect(list).toHaveTextContent("Fix bugs · rim-ui");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("changes a routine without its URL, keeping the token when left empty", async () => {
    ipc.claudeRoutines.mockResolvedValue([{ id: "trig_abc", name: "Fix bugs", repos: "" }]);
    ipc.saveClaudeRoutine.mockResolvedValue({ id: "trig_abc", name: "Fix more", repos: "" });
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Fix bugs" }));
    const dialog = screen.getByRole("dialog", { name: "Change Fix bugs" });
    expect(within(dialog).getByLabelText("Trigger URL")).toHaveAttribute("readonly");
    expect(within(dialog).getByLabelText("Token")).toHaveAttribute("placeholder", "Unchanged");
    const name = within(dialog).getByLabelText("Name in RIM");
    await userEvent.clear(name);
    await userEvent.type(name, "Fix more");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(ipc.saveClaudeRoutine).toHaveBeenCalledWith({
      id: "trig_abc",
      name: "Fix more",
      repos: "",
      url: null,
      token: null,
    });
  });

  it("removes a routine after a confirmation", async () => {
    ipc.claudeRoutines.mockResolvedValue([{ id: "trig_abc", name: "Fix bugs", repos: "" }]);
    render(<CloudAgentsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Fix bugs" }));
    const dialog = screen.getByRole("dialog", { name: "Remove Fix bugs?" });
    ipc.claudeRoutines.mockResolvedValue([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(ipc.removeClaudeRoutine).toHaveBeenCalledWith("trig_abc");
    await vi.waitFor(() =>
      expect(screen.queryByRole("list", { name: "Claude Code routines" })).not.toBeInTheDocument(),
    );
  });
});
