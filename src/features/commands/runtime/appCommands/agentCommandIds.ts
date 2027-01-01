/** Approves the open agent request, after a warning. */
export const APPROVE_AGENT_REQUEST = "agents.approve_request";
/** Refuses the open agent request. */
export const REFUSE_AGENT_REQUEST = "agents.refuse_request";
/** Connects the program waiting to pair, after a warning. */
export const APPROVE_AGENT_PAIRING = "agents.approve_pairing";
/** Refuses the program waiting to pair. */
export const REFUSE_AGENT_PAIRING = "agents.refuse_pairing";

/** Opens the dialog that connects an agent from the app and shows its token once. */
export const CONNECT_AGENT = "agents.connect_agent";

/** Opens the agent sessions page. */
export const OPEN_AGENT_SESSIONS = "workspace.open_agent_sessions";
/** Goes to the last agent session, or from a session back to where the person was. */
export const TOGGLE_AGENT_SESSION = "workspace.toggle_agent_session";
/** Opens or closes the menu of agent sessions under the top bar. */
export const OPEN_AGENT_SESSIONS_MENU = "workspace.open_agent_sessions_menu";
/** Opens the dialog that starts an agent session. */
export const START_AGENT_SESSION = "agents.start_session";
/** Stops the agent session that is open. */
export const STOP_AGENT_SESSION = "agents.stop_session";
/** Cancels the turn of the agent session that is open. */
export const CANCEL_AGENT_TURN = "agents.cancel_turn";
/** Shows or hides what the agent of the session that is open runs in the background. */
export const TOGGLE_BACKGROUND = "agents.toggle_background";
/** Goes to that list, to stop one of the commands in it. */
export const STOP_BACKGROUND_COMMAND = "agents.stop_background_command";
/** Opens the rename field of the agent session that is open. */
export const RENAME_AGENT_SESSION = "agents.rename_session";
/** Fills the open project session's composer with the request for a handoff note. */
export const WRAP_UP_PROJECT = "agents.wrap_up_project";
/** Asks an agent session for a briefing on a project. */
export const BRIEF_PROJECT = "agents.brief_project";
/** Opens the start dialog to start the lead of one of the open project's agent teams. */
export const START_LEAD_SESSION = "agents.start_lead_session";
/** Stops the lead and workers of one agent team, after a confirmation. */
export const STOP_TEAM = "agents.stop_team";

/** Asks an agent session about the selected message. */
export const ASK_AGENT_ABOUT_MESSAGE = "agents.ask_about_message";
/** Asks an agent session about the open conversation. */
export const ASK_AGENT_ABOUT_CONVERSATION = "agents.ask_about_conversation";

/** Hands the selected message, and the ones before it, to a cloud agent. */
export const SEND_MESSAGE_TO_CLOUD = "agents.send_message_to_cloud";
/** Hands the open channel's latest messages to a cloud agent. */
export const SEND_CONVERSATION_TO_CLOUD = "agents.send_conversation_to_cloud";
/** Hands a new task, with no messages, to a cloud agent. */
export const NEW_CLOUD_TASK = "agents.new_cloud_task";

/** The commands that answer a waiting agent: its request, or its asking to connect. */
export const AGENT_ANSWER_COMMAND_IDS: readonly string[] = [
  APPROVE_AGENT_REQUEST,
  REFUSE_AGENT_REQUEST,
  APPROVE_AGENT_PAIRING,
  REFUSE_AGENT_PAIRING,
];

/**
 * The app commands that answer and manage agents. Each is the person's own act: none is ever
 * offered to an agent as a tool or run for one.
 */
export const AGENT_MANAGEMENT_COMMAND_IDS: ReadonlySet<string> = new Set([
  ...AGENT_ANSWER_COMMAND_IDS,
  "agents.disconnect",
  "agents.choose_reads",
  "agents.choose_plugin_commands",
  "agents.open_runs",
  "agents.open_record",
  "agents.clear_record",
  CONNECT_AGENT,
  START_AGENT_SESSION,
  STOP_AGENT_SESSION,
  CANCEL_AGENT_TURN,
  TOGGLE_BACKGROUND,
  STOP_BACKGROUND_COMMAND,
  RENAME_AGENT_SESSION,
  ASK_AGENT_ABOUT_MESSAGE,
  ASK_AGENT_ABOUT_CONVERSATION,
  OPEN_AGENT_SESSIONS,
  TOGGLE_AGENT_SESSION,
  OPEN_AGENT_SESSIONS_MENU,
  SEND_MESSAGE_TO_CLOUD,
  SEND_CONVERSATION_TO_CLOUD,
  NEW_CLOUD_TASK,
  BRIEF_PROJECT,
  WRAP_UP_PROJECT,
  START_LEAD_SESSION,
  STOP_TEAM,
]);

/** The commands a held key runs once. */
export const ONCE_PER_PRESS_COMMAND_IDS: ReadonlySet<string> = new Set([
  CANCEL_AGENT_TURN,
  TOGGLE_BACKGROUND,
  STOP_BACKGROUND_COMMAND,
  TOGGLE_AGENT_SESSION,
  OPEN_AGENT_SESSIONS_MENU,
]);

/**
 * The commands a keybind runs in a small window, on the session shown there. Any other runs in
 * the main window.
 */
export const SMALL_WINDOW_COMMAND_IDS: ReadonlySet<string> = new Set([
  CANCEL_AGENT_TURN,
  TOGGLE_BACKGROUND,
  STOP_BACKGROUND_COMMAND,
  STOP_AGENT_SESSION,
  RENAME_AGENT_SESSION,
  WRAP_UP_PROJECT,
  STOP_TEAM,
  START_LEAD_SESSION,
  "workspace.open_in_window",
  "app.minimize_window",
  "app.toggle_maximize_window",
  "app.close_window",
]);
