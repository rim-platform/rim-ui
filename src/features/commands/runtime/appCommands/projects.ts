import { detectPlatform } from "../../../../core/runtime/runtime";
import { toast } from "../../../../shared/toast";
import { useShellStore } from "../../../../shell/state/useShellStore";
import { useProjectMenuStore } from "../../../projects/state/useProjectMenuStore";
import { useNewProjectStore } from "../../../projects/state/useNewProjectStore";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import type { CommandDefinition } from "../../types";
import type { LocalHandler } from "../commandDispatcher";
import { localCommand } from "./localCommand";
import {
  NEW_PROJECT,
  OPEN_PROJECTS,
  PROJECT_MENU_TRIGGER_ATTRIBUTE,
  SWITCH_PROJECT,
} from "./projectCommandIds";

/** What the project commands say in an app without projects. */
export const PROJECTS_DESKTOP_ONLY_MESSAGE = "Projects need the desktop app";

/** Whether this app has projects; when it does not, says so. */
function hasProjects(): boolean {
  if (detectPlatform() === "desktop") return true;
  toast.info(PROJECTS_DESKTOP_ONLY_MESSAGE);
  return false;
}

export const PROJECT_COMMANDS: CommandDefinition[] = [
  localCommand(
    OPEN_PROJECTS,
    "Projects",
    "Open Projects",
    "Open the project you had open last, or the list of projects",
  ),
  localCommand(
    NEW_PROJECT,
    "Projects",
    "New project…",
    "Put the workspaces, channels and folder of one piece of work together",
  ),
  localCommand(SWITCH_PROJECT, "Projects", "Switch project…", "Find a project by name and open it"),
];

export const PROJECT_HANDLERS: Record<string, LocalHandler> = {
  [OPEN_PROJECTS]: () => {
    if (!hasProjects()) return;
    const id = useProjectsStore.getState().lastOpenedId;
    useShellStore
      .getState()
      .setMainSurface(id === null ? { kind: "projects" } : { kind: "project", id });
  },
  [NEW_PROJECT]: () => {
    if (!hasProjects()) return;
    useNewProjectStore.getState().show();
  },
  [SWITCH_PROJECT]: () => {
    if (!hasProjects()) return;
    const menu = useProjectMenuStore.getState();
    if (menu.open) {
      menu.close();
      return;
    }
    const onProject = useShellStore.getState().mainSurface.kind === "project";
    const trigger = onProject
      ? document.querySelector<HTMLElement>(`[${PROJECT_MENU_TRIGGER_ATTRIBUTE}]`)
      : null;
    menu.show(trigger);
  },
};
