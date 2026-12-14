/** Opens the project opened last, or the list of projects. */
export const OPEN_PROJECTS = "workspace.open_projects";
/** Opens the dialog that makes a project. */
export const NEW_PROJECT = "workspace.new_project";

/** Opens the menu that finds a project by name and opens it. */
export const SWITCH_PROJECT = "workspace.switch_project";

/** The commands for projects, which the desktop app has. */
export const PROJECT_COMMAND_IDS: readonly string[] = [OPEN_PROJECTS, NEW_PROJECT, SWITCH_PROJECT];

/** The attribute of the name button on a project's page, which the menu hangs under. */
export const PROJECT_MENU_TRIGGER_ATTRIBUTE = "data-project-menu-trigger";
