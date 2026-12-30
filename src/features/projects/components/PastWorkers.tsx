import { useMemo } from "react";

import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import type { EndedLead } from "../hooks/useEndedLeadRows";
import { useEndedWorkers } from "../hooks/useEndedWorkers";
import { teamFoldKey } from "../state/useTeamFoldStore";
import type { PastWorker } from "../state/useWorkerHistoryStore";
import { EndedLeadItem } from "./EndedLeads";
import {
  CleanUpButton,
  ForgetButton,
  PastBox,
  PastFold,
  PastFolderLine,
  PastFootnote,
  PlaceButtons,
  PlaceLine,
  ShowChangesButton,
} from "./PastEntryParts";
import { tagOf, whenText } from "./pastEntryText";

/**
 * Past workers and ended leads of several teams in one list, newest first, each with its team's
 * name and the leads marked as such, with the line under them that says what this device keeps.
 */
export function PastOfTeams({
  workers,
  leads,
}: {
  workers: readonly PastWorker[];
  leads: readonly EndedLead[];
}) {
  const items = [
    ...workers.map((worker) => ({
      startedAt: worker.startedAt,
      item: <PastWorkerItem key={worker.id} worker={worker} showTeam />,
    })),
    ...leads.map((lead) => ({
      startedAt: lead.startedAt,
      item: <EndedLeadItem key={lead.key} lead={lead} showTeam />,
    })),
  ].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return (
    <>
      <ul className="mt-1 space-y-2">{items.map(({ item }) => item)}</ul>
      <PastFootnote />
    </>
  );
}

/**
 * A team's ended workers on this device, newest first, under a fold that is closed by default;
 * nothing until the team has one.
 *
 * @param liveKeys - The session keys of the team's workers in memory, which its rows show instead.
 */
export function PastWorkers({
  projectId,
  teamId,
  liveKeys,
}: {
  projectId: string;
  teamId: string;
  liveKeys: readonly string[];
}) {
  const ended = useEndedWorkers(projectId);
  const workers = useMemo(() => {
    const live = new Set(liveKeys);
    return ended.filter((worker) => worker.teamId === teamId && !live.has(worker.id));
  }, [ended, teamId, liveKeys]);
  if (workers.length === 0) return null;
  return (
    <PastFold
      foldKey={teamFoldKey(projectId, teamId)}
      label={
        <>
          Past workers
          <span className="text-xs font-normal text-rim-text-muted">· {workers.length}</span>
        </>
      }
      heading="h4"
      className="border-t border-rim-line px-3 py-2"
    >
      <ul className="mt-1 space-y-2">
        {workers.map((worker) => (
          <PastWorkerItem key={worker.id} worker={worker} showTeam={false} />
        ))}
      </ul>
      <PastFootnote />
    </PastFold>
  );
}

/** Who gave a past worker its task: its lead by name when it is known, else its team's lead. */
function taskFrom(worker: PastWorker): string {
  return worker.leadName !== null && worker.leadName.trim() !== ""
    ? showInvisibleCharacters(worker.leadName)
    : `${showInvisibleCharacters(worker.teamName)}'s lead`;
}

/**
 * One past worker: a line that opens to its task, result, folder and what can be done with it.
 *
 * @param showTeam - Whether its line starts with its team's name.
 */
function PastWorkerItem({ worker, showTeam }: { worker: PastWorker; showTeam: boolean }) {
  const name = showInvisibleCharacters(worker.name);
  return (
    <PastBox
      name={name}
      tag={tagOf(worker)}
      meta={[
        showTeam ? showInvisibleCharacters(worker.teamName) : null,
        showInvisibleCharacters(worker.program),
        worker.model === null ? null : showInvisibleCharacters(worker.model),
        whenText(worker.startedAt, worker.endedAt),
      ]}
      line={<PlaceLine entry={worker} name={name} />}
      toggleLabels={{ open: `Open ${name}`, fold: `Fold ${name}` }}
      testId="past-worker"
    >
      <div>
        <p className="text-xs font-semibold text-rim-text-muted">{`Task, from ${taskFrom(worker)}`}</p>
        <p className="whitespace-pre-wrap break-words text-sm text-rim-text">
          {showInvisibleCharacters(worker.task)}
        </p>
      </div>
      <div className="rounded-lg border border-rim-line bg-rim-panel px-3 py-2">
        <p className="text-xs font-semibold text-rim-text-muted">
          Its result <span className="font-normal">· written by the worker</span>
        </p>
        {worker.result === null || worker.result.trim() === "" ? (
          <p className="text-sm text-rim-text-muted">No result yet.</p>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-rim-text">
            {showInvisibleCharacters(worker.result)}
          </p>
        )}
      </div>
      <PastFolderLine entry={worker} />
      <div className="flex flex-wrap items-center gap-2">
        <ShowChangesButton entry={worker} />
        <PlaceButtons entry={worker} />
        <span className="flex-1" />
        <CleanUpButton entry={worker} />
        <ForgetButton entry={worker} name={name} />
      </div>
    </PastBox>
  );
}
