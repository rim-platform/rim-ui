/** The tools the Add an agent window offers, and how each one is set up. */

import { findPreset, type AcpPreset } from "../acp/acpPresets";
import { TOOL_SETUPS } from "./connectSnippets";

/** A tool a person can add as an agent. */
export interface AddAgentTool {
  /** Its setup's id in `TOOL_SETUPS`. */
  id: string;
  /** What the card and the steps call it. */
  label: string;
  /** What the agent is called in RIM when the person runs it themselves. */
  agentName: string;
  /** The preset RIM starts it with, or `null` when RIM can't start it. */
  presetId: AcpPreset["id"] | null;
}

/** The label of a setup in `TOOL_SETUPS`. */
function setupLabel(id: string): string {
  return TOOL_SETUPS.find((setup) => setup.id === id)?.label ?? id;
}

/** A tool named as its setup's tab is. */
function tool(id: string, presetId: AcpPreset["id"] | null): AddAgentTool {
  const label = setupLabel(id);
  return { id, label, agentName: label, presetId };
}

/** The tools with a ready-made setup, in the order the cards show them. */
export const ADD_AGENT_TOOLS: readonly AddAgentTool[] = [
  tool("claude-code", "claude-code"),
  tool("codex", "codex"),
  tool("gemini-cli", "gemini-cli"),
  tool("copilot-cli", "github-copilot"),
  tool("opencode", "opencode"),
  tool("cursor", null),
  tool("vscode", null),
];

/** The card for any other MCP client. */
export const OTHER_TOOL: AddAgentTool = {
  id: "generic",
  label: "Other (MCP)",
  agentName: "MCP agent",
  presetId: null,
};

/** Every card, the other MCP client last. */
export const ALL_ADD_AGENT_TOOLS: readonly AddAgentTool[] = [...ADD_AGENT_TOOLS, OTHER_TOOL];

/** @returns The preset RIM starts the tool with, or `undefined` when it has none. */
export function toolPreset(tool: AddAgentTool): AcpPreset | undefined {
  return findPreset(tool.presetId);
}

/** @returns The tool an agent added in the app is named after, or the other MCP client. */
export function toolNamed(name: string): AddAgentTool {
  return ALL_ADD_AGENT_TOOLS.find((tool) => tool.agentName === name) ?? OTHER_TOOL;
}
