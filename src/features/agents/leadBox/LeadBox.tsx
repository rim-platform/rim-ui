import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { SquareTerminal, X } from "lucide-react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { Button } from "../../../shared/ui/Button";
import { useConversation } from "../../conversations/api/useConversation";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { BaseBranch } from "../../projects/components/LeadBranch";
import { useProjectRepos, type ReposCheck } from "../../projects/hooks/useProjectRepos";
import { TEAM_INSTRUCTIONS_LENGTH, type AgentTeam } from "../../projects/state/projectTeam";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import { useMyServers } from "../../workspaces/api/useMyServers";
import type { ProjectRepo } from "../acp/workerFolder";
import { UncommittedWarning } from "../components/sessions/LeadFolderInfo";
import { needsChoice } from "../components/sessions/leadRepos";
import { unavailable, useFoundPrograms } from "../components/sessions/profileChoice";
import {
  LEAD_SANDBOX,
  noProgramText,
  openAgentSession,
  openAgentsSettings,
  runningInProjectSentence,
} from "../components/sessions/sessionText";
import { useRunningInProject } from "../components/sessions/useSessionStatuses";
import type { AskSubject } from "../runtime/askContext";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { offerProjectChannel } from "../state/useAskAgentStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { cancelBoxStart, fillLeadFromBox, projectMayRead, startFromBox } from "./startFromBox";
import { useLeadBoxStore, useLeadStartStore, type LeadBox as Box } from "./useLeadBoxStore";

const FIELD_CLASS =
  "rounded-lg border border-rim-line bg-rim-void text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";

interface LeadBoxProps {
  workspaceId: string;
  conversationId: string;
  /** The key the message box keeps its draft under, and this box its text. */
  textKey: string;
  /** The first message of the thread the box is in, or `null` in a channel. */
  rootMessageId: string | null;
  /**
   * Called when the box gives its place back to the message box while it has the focus, which the
   * message box then takes.
   */
  onHandBack?: () => void;
}

/**
 * The message box addressed to an agent team: what is written in it is the task of a new lead and
 * is never posted, saved as a draft or announced as typing. Only leaving the box, with Escape or
 * its X button, puts the text in the message box, unsent. Nothing is shown for a key without a box.
 */
export function LeadBox(props: LeadBoxProps) {
  const box = useLeadBoxStore((s) => s.boxes[props.textKey]);
  return box ? <OpenLeadBox {...props} box={box} /> : null;
}

function OpenLeadBox({
  workspaceId,
  conversationId,
  textKey,
  rootMessageId,
  onHandBack,
  box,
}: LeadBoxProps & { box: Box }) {
  const baseId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const update = useLeadBoxStore((s) => s.update);
  const inThread = rootMessageId !== null;

  const project = useProjectsStore((s) => s.projects.find((item) => item.id === box.projectId));
  const team = project?.local.teams.on
    ? project.local.teams.teams.find((item) => item.id === box.teamId)
    : undefined;
  const { data: conversation } = useConversation(workspaceId, conversationId);
  const { data: servers } = useMyServers();
  const subject: AskSubject = {
    workspaceId,
    conversationId,
    messageId: rootMessageId,
    channelName: conversation?.title ?? "channel",
    workspaceName: servers?.find((server) => server.id === workspaceId)?.name ?? "this workspace",
  };
  const channel = `#${showInvisibleCharacters(subject.channelName)}`;
  const teamName = team ? showInvisibleCharacters(team.name) : "";

  const profiles = useAgentProgramsStore((s) => s.profiles);
  const agents = useConnectedAgentsStore((s) => s.agents);
  const found = useFoundPrograms(profiles);
  const usable = profiles.filter((profile) => unavailable(profile, found, agents) === null);
  const profile =
    usable.find((item) => item.id === box.profileId) ??
    usable.find((item) => item.id === project?.local.profileId) ??
    usable[0] ??
    null;

  const folder = team ? (project?.local.folder ?? null) : null;
  const { check, checkAgain } = useProjectRepos(team ? box.projectId : null, folder);
  const start = useLeadStartStore((s) => s.starts[textKey]);
  const starting = start?.state === "starting";
  // Set while Enter waits for the project's folder to be read.
  const [waiting, setWaiting] = useState(false);
  // Set when that Enter started nothing, because files there are uncommitted.
  const [heldBack, setHeldBack] = useState(false);

  const ready = team !== undefined && profile !== null && folder !== null;
  const canStart = ready && check.kind !== "failed" && box.text.trim() !== "";

  /** Starts the lead, or opens the start dialog when its repositories have to be chosen. */
  const startNow = (repos: readonly ProjectRepo[]) => {
    if (!profile) return;
    if (needsChoice(repos)) {
      const { projectId, teamId } = box;
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId, teamId, profileId: profile.id, folder: null, lead: true }, (key) =>
          fillLeadFromBox(textKey, key, subject),
        );
      return;
    }
    void startFromBox(textKey, { profile, repos: undefined, subject });
  };

  const submit = () => {
    if (!canStart || starting) return;
    setHeldBack(false);
    if (check.kind === "read") startNow(check.repos);
    else setWaiting(true);
  };

  // An Enter pressed before the folder was read starts the lead now, unless the person has yet to
  // see that files there are uncommitted.
  useEffect(() => {
    if (!waiting || check.kind === "checking") return;
    setWaiting(false);
    if (!canStart || starting || check.kind !== "read") return;
    if (needsChoice(check.repos) || check.repos.every((repo) => repo.uncommitted === 0)) {
      startNow(check.repos);
    } else {
      setHeldBack(true);
    }
    // Only the folder's answer settles the wait; everything else is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, check]);

  const cancel = () => {
    setWaiting(false);
    cancelBoxStart(textKey);
    inputRef.current?.focus();
  };

  /** Gives the text back to the message box, unsent. */
  const leave = () => {
    cancelBoxStart(textKey);
    const { text } = useLeadBoxStore.getState().boxes[textKey] ?? box;
    useDraftStore.getState().setDraft(textKey, text);
    onHandBack?.();
    useLeadBoxStore.getState().close(textKey);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (starting) cancel();
    else leave();
  };

  useEffect(() => {
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }, []);

  // When the box goes while it has the focus, as when its lead took the task, the message box that
  // takes its place gets it.
  const handBack = useRef(onHandBack);
  handBack.current = onHandBack;
  useLayoutEffect(() => {
    const form = formRef.current;
    return () => {
      if (form?.contains(document.activeElement)) handBack.current?.();
    };
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    // The height set includes the borders, which the scroll height leaves out.
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
  }, [box.text]);

  // A live region is read out when its text changes, not when it appears.
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    setAnnounced(teamName === "" ? "" : `New lead in ${teamName}. Nothing is posted.`);
  }, [teamName]);

  return (
    <form
      ref={formRef}
      data-owns-escape=""
      aria-label={team ? `New lead in ${teamName}` : "New lead"}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={onKeyDown}
      className="relative flex flex-col border-t border-rim-line px-4 py-3"
    >
      <p role="status" className="sr-only">
        {announced}
      </p>
      <div className="space-y-2 rounded-lg border border-rim-accent/60 bg-rim-panel px-3 py-2">
        <div className="flex items-start gap-2">
          <SquareTerminal aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rim-accent" />
          <p className="min-w-0 flex-1 break-words text-sm text-rim-text">
            <span className="font-semibold">{team ? `New lead in ${teamName}` : "New lead"}</span>
            {project && (
              <span className="ml-2 text-xs text-rim-text-muted">
                {showInvisibleCharacters(project.about.name)}
              </span>
            )}
          </p>
          <button
            type="button"
            aria-label={`Back to writing in ${channel}`}
            title={`Back to writing in ${channel}`}
            onClick={leave}
            className="shrink-0 rounded p-0.5 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p id={`${baseId}-private`} className="text-xs text-rim-text">
          Goes only to the lead. Nothing is posted in {channel}.
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-rim-text-muted">
          {profiles.length > 0 && (
            <label className="flex min-w-0 items-center gap-2">
              Agent
              <select
                value={profile?.id ?? ""}
                disabled={starting}
                onChange={(event) => update(textKey, { profileId: event.target.value })}
                className={`${FIELD_CLASS} min-w-0 max-w-64 px-2 py-1`}
              >
                {profile === null && <option value="">None can start</option>}
                {profiles.map((item) => {
                  const reason = unavailable(item, found, agents);
                  const name = showInvisibleCharacters(item.name);
                  return (
                    <option key={item.id} value={item.id} disabled={reason !== null}>
                      {reason === null ? name : `${name} (${showInvisibleCharacters(reason)})`}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          {folder !== null && <StartsFrom check={check} waiting={waiting} />}
        </div>
        {project && team && (
          <Reading project={project} subject={subject} channel={channel} inThread={inThread} />
        )}
        {check.kind === "read" && !needsChoice(check.repos) && (
          <UncommittedWarning repos={check.repos} />
        )}
        {heldBack && !starting && (
          <p role="status" className="text-xs text-rim-text">
            The lead hasn&apos;t started. Press Enter again to start it without them.
          </p>
        )}
        <RunningCount projectId={project?.id ?? null} />
        {team && <Instructions textKey={textKey} box={box} team={team} disabled={starting} />}
        <p className="text-xs text-rim-text-muted">{LEAD_SANDBOX}</p>
        {!team ? (
          <Problem>This team is no longer there.</Problem>
        ) : (
          <>
            {folder === null && (
              <Problem>The project has no folder. Choose one in its settings.</Problem>
            )}
            {folder !== null && check.kind === "failed" && (
              <Problem action={{ label: "Check again", onClick: checkAgain }}>
                {showInvisibleCharacters(check.message)}
              </Problem>
            )}
            {profile === null && (
              <Problem action={{ label: "Open Settings > Agents", onClick: openAgentsSettings }}>
                {profiles.length === 0 ? noProgramText(agents) : "None of your agents can start."}
              </Problem>
            )}
          </>
        )}
        {start?.state === "failed" && (
          <Problem
            action={
              start.sessionKey === null
                ? undefined
                : {
                    label: "Open its session",
                    onClick: () => openAgentSession(start.sessionKey as string),
                  }
            }
          >
            {showInvisibleCharacters(start.message)}
          </Problem>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <textarea
            ref={inputRef}
            data-composer-input={inThread ? undefined : true}
            data-thread-composer-input={inThread ? true : undefined}
            rows={1}
            value={box.text}
            placeholder="What should it do?"
            aria-label={team ? `Task for a new lead in ${teamName}` : "Task for a new lead"}
            aria-describedby={`${baseId}-private`}
            onChange={(event) => update(textKey, { text: event.target.value })}
            onFocus={() => {
              if (!inThread) useShellStore.getState().setFocusedSurface("composer");
              useShellStore.getState().setNavigationMode(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              // The key that picked the team, held down, must not start the lead too.
              if (!event.repeat) submit();
            }}
            className={`${FIELD_CLASS} max-h-60 min-w-40 flex-1 resize-none px-3 py-2`}
          />
          {(starting || waiting) && (
            <Button type="button" variant="secondary" onClick={cancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={!canStart} isLoading={starting || waiting}>
            Start lead
          </Button>
        </div>
      </div>
    </form>
  );
}

/** What keeps the lead from starting, or why its last start failed, with what helps. */
function Problem({
  children,
  action,
}: {
  children: ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="min-w-0 break-words text-sm text-rim-danger">
        {children}
      </p>
      {action && (
        <Button type="button" size="sm" variant="secondary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** The branch or branches the lead's work starts from, once the project's folder was read. */
function StartsFrom({ check, waiting }: { check: ReposCheck; waiting: boolean }) {
  if (check.kind === "failed") return null;
  if (check.kind === "checking") {
    return (
      <p role="status">
        Checking the project&apos;s folder…{waiting && " The lead starts after that."}
      </p>
    );
  }
  const { repos } = check;
  if (needsChoice(repos)) {
    return <p>Its folder holds {repos.length} repositories. You choose the lead&apos;s next.</p>;
  }
  if (repos.length === 1) {
    return (
      <p>
        new branch from <BaseBranch branch={repos[0].branch} />
      </p>
    );
  }
  return <p>new branch in each of its {repos.length} repositories</p>;
}

/** What the lead may read of the channel, and the offer to let it when it may not. */
function Reading({
  project,
  subject,
  channel,
  inThread,
}: {
  project: Project;
  subject: AskSubject;
  channel: string;
  inThread: boolean;
}) {
  if (projectMayRead(project, subject)) {
    return (
      <p className="text-xs text-rim-text-muted">
        {inThread
          ? "Gets a link to this thread's first message. It can't read the replies yet."
          : `Gets a link to ${channel}.`}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-xs text-rim-text-muted">
        {showInvisibleCharacters(project.about.name)}&apos;s agents can&apos;t read {channel}. The
        lead gets only your text.
      </p>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => offerProjectChannel(project, subject)}
      >
        Let them read {channel}…
      </Button>
    </div>
  );
}

/** How many agents run in the project already, when any does. */
function RunningCount({ projectId }: { projectId: string | null }) {
  const count = useRunningInProject(projectId);
  if (count === 0) return null;
  return <p className="text-xs text-rim-text-muted">{runningInProjectSentence(count)}</p>;
}

/** What the line above the instructions says of them. */
function instructionsSentence(changed: string | null): string {
  if (changed === null) return "The team's instructions go first.";
  if (changed.trim() === "") return "The lead gets no instructions this time.";
  return "Your changed instructions go first, for this start only.";
}

/**
 * The lead instructions sent before the task, folded, to read or change for this start only;
 * nothing for a team without any.
 */
function Instructions({
  textKey,
  box,
  team,
  disabled,
}: {
  textKey: string;
  box: Box;
  team: AgentTeam;
  disabled: boolean;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const update = useLeadBoxStore((s) => s.update);
  if (team.leadInstructions === "" && box.instructions === null) return null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-rim-text-muted">{instructionsSentence(box.instructions)}</p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          onClick={() => setShown((before) => !before)}
        >
          Read or change
        </Button>
        {box.instructions !== null && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => update(textKey, { instructions: null })}
          >
            Use the team&apos;s
          </Button>
        )}
      </div>
      {shown && (
        <textarea
          id={id}
          rows={4}
          value={box.instructions ?? team.leadInstructions}
          maxLength={TEAM_INSTRUCTIONS_LENGTH}
          disabled={disabled}
          aria-label="Instructions for this lead"
          onChange={(event) => update(textKey, { instructions: event.target.value })}
          className={`${FIELD_CLASS} w-full resize-y px-3 py-2`}
        />
      )}
    </div>
  );
}
