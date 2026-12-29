import { useBoundKeystroke } from "../../../commands/hooks/useBoundKeystroke";
import {
  OPEN_AGENT_SESSIONS_MENU,
  TOGGLE_AGENT_SESSION,
} from "../../../commands/runtime/appCommands/agentCommandIds";
import { keystrokeLabel } from "../../../commands/runtime/keystrokeLabel";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { useSwitchTarget, type SwitchTarget } from "../../runtime/sessionSwitch";
import {
  liveSessionTitle,
  shownTitle,
  useAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { placeLabel } from "./placeLabel";
import { UNTITLED_SESSION } from "./sessionText";

/** Where the switch keybind goes, in words. */
function targetText(target: SwitchTarget): string {
  switch (target.kind) {
    case "session": {
      const entry = useAgentSessionsStore.getState().recent.find((item) => item.key === target.key);
      const title = (entry ? shownTitle(entry) : null) ?? liveSessionTitle(target.key);
      return `Last session: ${title ? showInvisibleCharacters(title) : UNTITLED_SESSION}`;
    }
    case "place":
      return `Back to ${placeLabel(target.place)}`;
    case "home":
      return "Back to Home";
    case "start":
      return "Start an agent session";
  }
}

/** One line of the tooltip, with its keystroke when one is bound. */
function Line({ text, keystroke }: { text: string; keystroke: string | null }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="min-w-0 max-w-64 truncate">{text}</span>
      {keystroke !== null && (
        <kbd className="shrink-0 rounded border border-rim-line px-1.5 font-mono text-[11px] text-rim-text-muted">
          {keystrokeLabel(keystroke)}
        </kbd>
      )}
    </div>
  );
}

/** What the Agent sessions button's tooltip says: where the switch goes, and the menu's keys. */
export function AgentSessionsTooltip() {
  const target = useSwitchTarget();
  const toggle = useBoundKeystroke(TOGGLE_AGENT_SESSION);
  const menu = useBoundKeystroke(OPEN_AGENT_SESSIONS_MENU);
  return (
    <div className="w-max max-w-[calc(100vw-3rem)] space-y-1 text-xs text-rim-text">
      <Line text={targetText(target)} keystroke={toggle} />
      <Line text="All sessions here" keystroke={menu} />
    </div>
  );
}
