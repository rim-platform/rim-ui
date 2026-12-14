import type { MainSurface } from "../state/useShellStore";

const ACROSS_WORKSPACES: ReadonlySet<MainSurface["kind"]> = new Set([
  "home",
  "unreads",
  "projects",
  "project",
]);

/**
 * Whether a main surface spans all workspaces, so that no workspace is the one shown and search
 * covers everything: Home, Unreads, the projects and a project.
 */
export function spansWorkspaces(kind: MainSurface["kind"]): boolean {
  return ACROSS_WORKSPACES.has(kind);
}
