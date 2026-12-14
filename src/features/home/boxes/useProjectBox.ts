import { useAgentSessionRows } from "../../agents/components/sessions/useAgentSessionRows";
import { useBriefStore } from "../../projects/state/useBriefStore";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import type { HomeBox } from "../layout/homeLayout";
import { readProjectSettings, type ProjectSettings } from "./settings";

/** What a project box flags, in the order it is chosen: the first that applies. */
export type ProjectStatus = "needs_you" | "working" | "brief_ready";

/** Whether the project's brief became ready after its page last showed one. */
function briefIsUnseen(project: Project): boolean {
  const readyAt = project.local.brief?.readyAt;
  if (!readyAt) return false;
  const seen = project.local.lastSeenBriefAt;
  return seen === null || Date.parse(readyAt) > Date.parse(seen);
}

/** The project of a box, or `undefined` when this device does not have it. */
export function useBoxProject(settings: ProjectSettings | null): Project | undefined {
  const projectId = settings?.projectId;
  return useProjectsStore((s) => s.projects.find((project) => project.id === projectId));
}

/** Whether `box` is a project box whose project is not on this device. */
export function useProjectAbsent(box: HomeBox): boolean {
  const settings = box.kind === "project" ? readProjectSettings(box.settings) : null;
  const project = useBoxProject(settings);
  return settings !== null && project === undefined;
}

/**
 * What a project needs from the person, from the sessions and the brief of this device: a session
 * waits for an answer, a session or a brief is working, or a brief is ready they have not seen.
 */
export function useProjectStatus(project: Project): ProjectStatus | null {
  const { waiting, working } = useAgentSessionRows({ projectId: project.id });
  const briefRunning = useBriefStore((s) => {
    const brief = s.briefs[project.id];
    return brief !== undefined && brief.state !== "failed";
  });
  if (waiting > 0) return "needs_you";
  if (working > 0 || briefRunning) return "working";
  return briefIsUnseen(project) ? "brief_ready" : null;
}
