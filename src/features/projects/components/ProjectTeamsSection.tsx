import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { logger } from "../../../core/logger";
import { Button } from "../../../shared/ui/Button";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { postingCovers, type AgentPosting } from "../../agents/runtime/posting";
import {
  useAgentProgramsStore,
  type AgentProgramProfile,
} from "../../agents/state/useAgentProgramsStore";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import {
  projectChannelChoices,
  useProjectChannels,
  type ProjectChannels,
} from "../hooks/useProjectChannels";
import { applyTeamSettings } from "../runtime/agentTeam";
import {
  MAX_TEAMS,
  MAX_WORKERS_LIMIT,
  newTeam,
  TEAM_INSTRUCTIONS_LENGTH,
  TEAM_NAME_LENGTH,
  type AgentTeam,
  type ProjectTeams,
  type ReportChannel,
  type TeamProgram,
} from "../state/projectTeam";
import type { Project } from "../state/useProjectsStore";

/** What a team name that is empty, too long or taken is refused with. */
export const TEAM_NAME_REFUSED = "Use 1 to 40 characters, not used by another team.";

/** What adding a team past {@link MAX_TEAMS} is refused with. */
export const TOO_MANY_TEAMS = "A project has at most 10 teams.";

/** What the section says while the project has no folder. */
export const TEAMS_NEED_FOLDER =
  "Choose the project's folder first. Workers get git worktrees of it.";

/** What the section says when a team's reports go to a channel while reading is off. */
export const REPORTS_NEED_READING =
  "Reports can't be posted while agents can't read this project. Turn reading on above, or keep reports in RIM.";

const LABEL_CLASS = "mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint";
const FIELD_CLASS =
  "rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40";
const HELP_CLASS = "mt-1 text-xs text-rim-text-muted";

/** One channel a team's reports can go to, as its select lists it. */
interface ChannelChoice {
  channel: ReportChannel;
  label: string;
}

/** The channels of the project a team's reports can go to. */
function reportChoices(project: Project, places: ProjectChannels): ChannelChoice[] {
  return projectChannelChoices(project, places).map(
    ({ workspaceId, workspaceName, channelId, title }) => ({
      channel: { workspaceId, channelId },
      label: `#${title ?? "channel"} in ${workspaceName}`,
    }),
  );
}

function sameChannel(a: ReportChannel, b: ReportChannel): boolean {
  return a.workspaceId === b.workspaceId && a.channelId === b.channelId;
}

/** Whether `name`, trimmed, is 1 to {@link TEAM_NAME_LENGTH} characters and no other team's. */
function nameAllowed(name: string, others: AgentTeam[]): boolean {
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= TEAM_NAME_LENGTH &&
    !others.some((team) => team.name.toLowerCase() === lower)
  );
}

/** The names of the added programs a team allows, in the order they were added. */
function allowedNames(team: AgentTeam, profiles: readonly AgentProgramProfile[]): string[] {
  return profiles
    .filter((profile) => team.programs[profile.id] !== undefined)
    .map((profile) => showInvisibleCharacters(profile.name));
}

/**
 * A project's agent teams in its settings: turning them on, and each named team's programs and
 * models its leads may start, how many workers each runs at once, where reports go and the
 * instructions for its leads and workers. Every change keeps the whole settings at once.
 */
export function ProjectTeamsSection({ project }: { project: Project }) {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const places = useProjectChannels([project]);
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const [newName, setNewName] = useState("");
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const baseId = useId();
  const { teams } = project.local;
  const noFolder = project.local.folder === null;
  const choices = reportChoices(project, places);

  const save = (next: ProjectTeams) => {
    applyTeamSettings(project.id, next).catch(() =>
      logger.warn("[RIM:projects] could not keep the team settings"),
    );
  };
  const saveTeam = (teamId: string, change: Partial<AgentTeam>) =>
    save({
      ...teams,
      teams: teams.teams.map((team) => (team.id === teamId ? { ...team, ...change } : team)),
    });

  const add = () => {
    const team = newTeam(newName, teams.teams);
    if (team === null) {
      setAddProblem(teams.teams.length >= MAX_TEAMS ? TOO_MANY_TEAMS : TEAM_NAME_REFUSED);
      return;
    }
    save({ ...teams, teams: [...teams.teams, team] });
    setOpenIds((ids) => new Set([...ids, team.id]));
    setNewName("");
    setAddProblem(null);
  };

  const toggleOpen = (teamId: string) =>
    setOpenIds((ids) => {
      const next = new Set(ids);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });

  return (
    <section
      aria-labelledby={`project-teams-${project.id}`}
      className="grid gap-4 border-t border-rim-line pt-6 sm:grid-cols-[12rem_minmax(0,1fr)]"
    >
      <div>
        <h2 id={`project-teams-${project.id}`} className="text-base font-semibold text-rim-text">
          Agent teams
        </h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Named teams, each with its own rules. A lead you start for a team can start other agents
          as its workers and direct them.
        </p>
      </div>
      <div className="min-w-0 space-y-4">
        <div className="flex items-start gap-3">
          <input
            id={`${baseId}-on`}
            type="checkbox"
            checked={teams.on}
            disabled={!teams.on && noFolder}
            onChange={(event) => save({ ...teams, on: event.target.checked })}
            aria-describedby={noFolder ? `${baseId}-folder` : undefined}
            className="mt-1 accent-rim-accent"
          />
          <div className="min-w-0">
            <label htmlFor={`${baseId}-on`} className="block text-sm font-medium text-rim-text">
              Let leads start and direct workers in this project
            </label>
            {noFolder && (
              <p id={`${baseId}-folder`} className="mt-0.5 text-sm text-rim-text-muted">
                {TEAMS_NEED_FOLDER}
              </p>
            )}
          </div>
        </div>
        {teams.on && (
          <>
            <p className="rounded-lg border border-rim-warm/40 bg-rim-warm/10 px-3 py-2 text-sm text-rim-warm">
              Leads and workers run as you, with their own tools and permission settings, each in a
              git worktree RIM makes next to the project's folder. RIM doesn't sandbox them, and
              deletes their folders and branches only when you clean them up. Only you answer what
              they ask.
            </p>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-rim-text">Teams</h3>
                <span className="text-xs text-rim-text-muted">
                  {teams.teams.length} of {MAX_TEAMS}
                </span>
              </div>
              {teams.teams.length > 0 && (
                <ul className="space-y-2">
                  {teams.teams.map((team) => (
                    <TeamCard
                      key={team.id}
                      team={team}
                      others={teams.teams.filter((other) => other.id !== team.id)}
                      profiles={profiles}
                      choices={choices}
                      places={places}
                      agentsRead={project.local.agentsRead}
                      posting={project.local.posting}
                      open={openIds.has(team.id)}
                      onToggle={() => toggleOpen(team.id)}
                      onChange={(change) => saveTeam(team.id, change)}
                      onRemove={() =>
                        save({
                          ...teams,
                          teams: teams.teams.filter((other) => other.id !== team.id),
                        })
                      }
                    />
                  ))}
                </ul>
              )}
              <form
                className="flex flex-wrap items-start gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  add();
                }}
              >
                <input
                  type="text"
                  aria-label="New team's name"
                  value={newName}
                  placeholder="New team's name, such as Backend"
                  onChange={(event) => {
                    setNewName(event.target.value);
                    setAddProblem(null);
                  }}
                  aria-invalid={addProblem !== null}
                  aria-describedby={addProblem !== null ? `${baseId}-add-problem` : undefined}
                  className={`${FIELD_CLASS} min-w-0 flex-1 basis-48`}
                />
                <Button type="submit" variant="secondary">
                  Add team
                </Button>
              </form>
              {addProblem !== null && (
                <p id={`${baseId}-add-problem`} role="alert" className="text-sm text-rim-danger">
                  {addProblem}
                </p>
              )}
            </div>
          </>
        )}
        <p className="text-xs text-rim-text-muted">
          Turning agent teams off stops every team. Removing a team stops its leads and workers;
          their folders and branches stay.
        </p>
      </div>
    </section>
  );
}

interface TeamCardProps {
  team: AgentTeam;
  /** The project's other teams, whose names this one's may not take. */
  others: AgentTeam[];
  profiles: readonly AgentProgramProfile[];
  choices: ChannelChoice[];
  places: ProjectChannels;
  /** Whether the project's agents may read its places. */
  agentsRead: boolean;
  posting: AgentPosting;
  open: boolean;
  onToggle: () => void;
  onChange: (change: Partial<AgentTeam>) => void;
  onRemove: () => void;
}

/** One team, folded to a summary line or open with its settings. */
function TeamCard({
  team,
  others,
  profiles,
  choices,
  places,
  agentsRead,
  posting,
  open,
  onToggle,
  onChange,
  onRemove,
}: TeamCardProps) {
  const baseId = useId();
  const name = showInvisibleCharacters(team.name);
  const allowed = allowedNames(team, profiles);
  const { reportChannel } = team;
  const reportName =
    reportChannel === null
      ? null
      : `#${places.titleOf(reportChannel.workspaceId, reportChannel.channelId) ?? "channel"}`;
  const summary = [
    allowed.length > 0 ? allowed.join(", ") : "Nothing allowed yet",
    `${team.maxWorkers} ${team.maxWorkers === 1 ? "worker" : "workers"} per lead`,
    reportName !== null ? `reports to ${reportName}` : "reports kept in RIM",
  ].join(" · ");

  return (
    <li className="rounded-lg border border-rim-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${baseId}-body`}
        onClick={onToggle}
        className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-rim-panel-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
      >
        {open ? (
          <ChevronDown aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rim-text-muted" />
        ) : (
          <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rim-text-muted" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-rim-text">{name}</span>
          {!open && <span className="block text-xs text-rim-text-muted">{summary}</span>}
        </span>
      </button>
      {open && (
        <div
          id={`${baseId}-body`}
          role="group"
          aria-label={`${name} settings`}
          className="space-y-4 border-t border-rim-line px-3 py-3"
        >
          <TeamName team={team} others={others} onChange={onChange} />
          <fieldset className="min-w-0 space-y-2">
            <legend className={LABEL_CLASS}>What its leads may start without asking</legend>
            {profiles.length === 0 ? (
              <p className="text-sm text-rim-text-muted">No agent programs added yet.</p>
            ) : (
              <ul className="space-y-2">
                {profiles.map((profile) => (
                  <ProgramRow
                    key={profile.id}
                    profile={profile}
                    program={team.programs[profile.id]}
                    onChange={(program) => {
                      const { [profile.id]: _gone, ...rest } = team.programs;
                      onChange({
                        programs: program === undefined ? rest : { ...rest, [profile.id]: program },
                      });
                    }}
                  />
                ))}
              </ul>
            )}
          </fieldset>
          <div>
            <label htmlFor={`${baseId}-workers`} className={LABEL_CLASS}>
              Workers per lead
            </label>
            <select
              id={`${baseId}-workers`}
              value={team.maxWorkers}
              onChange={(event) => onChange({ maxWorkers: Number(event.target.value) })}
              aria-describedby={`${baseId}-workers-help`}
              className={FIELD_CLASS}
            >
              {Array.from({ length: MAX_WORKERS_LIMIT }, (_, index) => index + 1).map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
            <p id={`${baseId}-workers-help`} className={HELP_CLASS}>
              From 1 to 5 at once, for each lead of this team. A start past it asks you. There is no
              limit on leads: only you can start one.
            </p>
          </div>
          <TeamReports
            team={team}
            choices={choices}
            places={places}
            agentsRead={agentsRead}
            posting={posting}
            onChange={onChange}
          />
          <InstructionsField
            label="Instructions for its leads"
            help="Added by RIM to the first message you send each lead. You can read and change them there, for that lead only."
            value={team.leadInstructions}
            onSave={(leadInstructions) => onChange({ leadInstructions })}
          />
          <InstructionsField
            label="Instructions for its workers"
            help="Added by RIM to every task and message the lead sends a worker, with a request to end with a short report, so the lead reads a short result and spends fewer tokens."
            value={team.workerInstructions}
            onSave={(workerInstructions) => onChange({ workerInstructions })}
          />
          <RemoveTeam name={name} onRemove={onRemove} />
        </div>
      )}
    </li>
  );
}

/** A team's name field, kept on blur or Enter when it is allowed. */
function TeamName({
  team,
  others,
  onChange,
}: {
  team: AgentTeam;
  others: AgentTeam[];
  onChange: (change: Partial<AgentTeam>) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(team.name);
  const [refused, setRefused] = useState(false);

  const commit = () => {
    if (draft === team.name) return;
    if (!nameAllowed(draft, others)) {
      setRefused(true);
      setDraft(team.name);
      return;
    }
    const trimmed = draft.trim();
    setDraft(trimmed);
    if (trimmed !== team.name) onChange({ name: trimmed });
  };

  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>
        Name
      </label>
      <input
        id={id}
        type="text"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setRefused(false);
        }}
        onBlur={commit}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        aria-invalid={refused}
        aria-describedby={refused ? `${id}-problem` : undefined}
        className={`${FIELD_CLASS} w-full`}
      />
      {refused && (
        <p id={`${id}-problem`} role="alert" className="mt-1 text-sm text-rim-danger">
          {TEAM_NAME_REFUSED}
        </p>
      )}
    </div>
  );
}

/** One added program in a team: whether its leads may start it, which models, and which first. */
function ProgramRow({
  profile,
  program,
  onChange,
}: {
  profile: AgentProgramProfile;
  /** What the team allows of it, or `undefined` when nothing. */
  program: TeamProgram | undefined;
  /** Keeps what the team allows of it, or with `undefined` allows nothing. */
  onChange: (program: TeamProgram | undefined) => void;
}) {
  const baseId = useId();
  const name = showInvisibleCharacters(profile.name);
  const known = profile.knownModels?.options ?? [];
  const nameOf = (value: string) => known.find((model) => model.value === value)?.name ?? value;
  const models = program?.models;
  const defaults =
    models === undefined ? [] : models === "any" ? known.map((model) => model.value) : models;
  const defaultModel = program?.defaultModel ?? null;
  const defaultChoices =
    defaultModel !== null && !defaults.includes(defaultModel)
      ? [...defaults, defaultModel]
      : defaults;

  return (
    <li role="group" aria-label={name} className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          id={`${baseId}-allow`}
          type="checkbox"
          checked={program !== undefined}
          onChange={(event) =>
            onChange(event.target.checked ? { models: "any", defaultModel: null } : undefined)
          }
          className="accent-rim-accent"
        />
        <label htmlFor={`${baseId}-allow`} className="text-sm text-rim-text">
          {name}
        </label>
      </div>
      {program !== undefined && (
        <div className="ml-6 space-y-2">
          <select
            aria-label={`Models of ${name}`}
            value={program.models === "any" ? "any" : "only"}
            onChange={(event) =>
              onChange(
                event.target.value === "any"
                  ? { ...program, models: "any" }
                  : { models: defaultModel !== null ? [defaultModel] : [], defaultModel },
              )
            }
            className={FIELD_CLASS}
          >
            <option value="any">Any model it offers</option>
            {(known.length > 0 || program.models !== "any") && (
              <option value="only">Only the models I choose</option>
            )}
          </select>
          {known.length === 0 && (
            <p className="text-xs text-rim-text-muted">Hasn't listed its models yet.</p>
          )}
          {program.models !== "any" && known.length > 0 && (
            <ul aria-label={`Models ${name} may use`} className="space-y-1">
              {known.map((model, index) => {
                const list = program.models === "any" ? [] : program.models;
                const checked = list.includes(model.value);
                const id = `${baseId}-model-${index}`;
                return (
                  <li key={model.value} className="flex items-center gap-2">
                    <input
                      id={id}
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...list, model.value]
                          : list.filter((value) => value !== model.value);
                        onChange({
                          models: next,
                          defaultModel:
                            defaultModel !== null && next.includes(defaultModel)
                              ? defaultModel
                              : null,
                        });
                      }}
                      className="accent-rim-accent"
                    />
                    <label htmlFor={id} className="text-sm text-rim-text">
                      {showInvisibleCharacters(model.name)}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div>
            <label htmlFor={`${baseId}-default`} className={LABEL_CLASS}>
              When the lead names none
            </label>
            <select
              id={`${baseId}-default`}
              value={defaultModel ?? ""}
              onChange={(event) =>
                onChange({ ...program, defaultModel: event.target.value || null })
              }
              className={FIELD_CLASS}
            >
              {defaultChoices.map((value) => (
                <option key={value} value={value}>
                  {showInvisibleCharacters(nameOf(value))}
                </option>
              ))}
              <option value="">{name}'s own default</option>
            </select>
          </div>
        </div>
      )}
    </li>
  );
}

/** Where a team's reports go: kept in RIM, or a channel of the project the lead may ask to post to. */
function TeamReports({
  team,
  choices,
  places,
  agentsRead,
  posting,
  onChange,
}: {
  team: AgentTeam;
  choices: ChannelChoice[];
  places: ProjectChannels;
  agentsRead: boolean;
  posting: AgentPosting;
  onChange: (change: Partial<AgentTeam>) => void;
}) {
  const baseId = useId();
  const { reportChannel } = team;
  const listed =
    reportChannel === null || choices.some((choice) => sameChannel(choice.channel, reportChannel))
      ? choices
      : [
          ...choices,
          {
            channel: reportChannel,
            label: `#${places.titleOf(reportChannel.workspaceId, reportChannel.channelId) ?? "channel"}`,
          },
        ];
  const selected =
    reportChannel === null
      ? 0
      : listed.findIndex((choice) => sameChannel(choice.channel, reportChannel));

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className={LABEL_CLASS}>Reports</legend>
      <label className="flex items-center gap-2 text-sm text-rim-text">
        <input
          type="radio"
          name={`${baseId}-reports`}
          checked={reportChannel === null}
          onChange={() => onChange({ reportChannel: null })}
          className="accent-rim-accent"
        />
        Keep them in RIM, on this project's page
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-rim-text">
          <input
            type="radio"
            name={`${baseId}-reports`}
            checked={reportChannel !== null}
            disabled={listed.length === 0}
            onChange={() => onChange({ reportChannel: listed[0]?.channel ?? null })}
            className="accent-rim-accent"
          />
          Let the lead ask to post them to
        </label>
        <select
          aria-label="Report channel"
          value={selected}
          disabled={reportChannel === null || listed.length === 0}
          onChange={(event) =>
            onChange({ reportChannel: listed[Number(event.target.value)].channel })
          }
          className={`${FIELD_CLASS} min-w-0 max-w-full`}
        >
          {listed.map((choice, index) => (
            <option key={`${choice.channel.workspaceId}-${choice.channel.channelId}`} value={index}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      {reportChannel === null ? (
        <p className={HELP_CLASS}>
          Your teammates see a report only after you confirm it, unless you let agents post in its
          channel without asking.
        </p>
      ) : (
        agentsRead && (
          <p className={HELP_CLASS}>
            {postingCovers(posting, reportChannel.workspaceId, reportChannel.channelId)
              ? "Reports are posted there without asking."
              : "RIM asks you before each report."}
          </p>
        )
      )}
      {reportChannel !== null && !agentsRead && (
        <p className="text-sm text-rim-warm">{REPORTS_NEED_READING}</p>
      )}
    </fieldset>
  );
}

/** A team's instructions for its lead or its workers, kept on blur. */
function InstructionsField({
  label,
  help,
  value,
  onSave,
}: {
  label: string;
  help: string;
  value: string;
  onSave: (value: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </label>
        <span className="text-xs text-rim-text-faint">
          {draft.length}/{TEAM_INSTRUCTIONS_LENGTH}
        </span>
      </div>
      <textarea
        id={id}
        value={draft}
        maxLength={TEAM_INSTRUCTIONS_LENGTH}
        rows={4}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const trimmed = draft.trim().slice(0, TEAM_INSTRUCTIONS_LENGTH);
          setDraft(trimmed);
          if (trimmed !== value) onSave(trimmed);
        }}
        aria-describedby={`${id}-help`}
        className={`${FIELD_CLASS} w-full resize-y`}
      />
      <p id={`${id}-help`} className={HELP_CLASS}>
        {help}
      </p>
    </div>
  );
}

/** Remove team…, which asks first. */
function RemoveTeam({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      <Button type="button" variant="danger" size="sm" onClick={() => setConfirming(true)}>
        Remove team…
      </Button>
      {confirming && (
        <ConfirmActionDialog
          title={`Remove the ${name} team?`}
          description="Its lead and workers stop. Their folders and branches stay."
          confirmLabel="Remove team"
          danger
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onRemove();
          }}
        />
      )}
    </div>
  );
}
