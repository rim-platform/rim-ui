import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, SquareTerminal, X } from "lucide-react";

import { Button } from "../../../shared/ui/Button";
import { statusWord } from "../../projects/components/memberStatus";
import { StatusDot, StatusWord } from "../../projects/components/MemberStatusParts";
import { memberStatusOf } from "../../projects/runtime/agentTeam";
import { BackgroundCount } from "../components/sessions/sessionParts";
import { openAgentSession } from "../components/sessions/sessionText";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { dismissAgentSession, isLiveStatus } from "../state/useAgentSessionsStore";
import type { OfferedLead } from "./leadTeams";
import { useLeadOriginsStore } from "./useLeadOriginsStore";
import { useLeadsInMemory } from "./useOfferedLeads";

/** The most leads shown without folding them into one line. */
const SHOWN_UNFOLDED = 2;

interface LeadStripProps {
  workspaceId: string;
  conversationId: string;
  /** The thread's first message, for the leads started in it alone, or `null` for the channel's. */
  rootMessageId: string | null;
}

/**
 * The leads started from a channel's message box, those of its threads too, or from one thread's:
 * what each does and a way to it. Nothing is shown while none of them runs or has failed.
 */
export function LeadStrip({ workspaceId, conversationId, rootMessageId }: LeadStripProps) {
  const origins = useLeadOriginsStore((s) => s.origins);
  const inMemory = useLeadsInMemory();
  const leads = useMemo(
    () =>
      inMemory.filter(({ sessionKey, status }) => {
        const origin = origins[sessionKey];
        return (
          origin?.workspaceId === workspaceId &&
          origin.conversationId === conversationId &&
          (rootMessageId === null || origin.rootMessageId === rootMessageId) &&
          (isLiveStatus(status) || status === "failed")
        );
      }),
    [inMemory, origins, workspaceId, conversationId, rootMessageId],
  );
  if (leads.length === 0) return null;
  return <Strip key={`${conversationId} ${rootMessageId}`} leads={leads} />;
}

function Strip({ leads }: { leads: OfferedLead[] }) {
  const listId = useId();
  const [unfolded, setUnfolded] = useState(false);
  const announcement = useWaitAnnouncement(leads);
  const folds = leads.length > SHOWN_UNFOLDED;
  const waiting = leads.filter(({ status }) => status === "waiting").length;
  const Chevron = unfolded ? ChevronDown : ChevronRight;
  return (
    <div
      role="group"
      aria-label="Leads from here"
      className="border-t border-rim-line px-4 py-1.5 text-xs"
    >
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {folds && (
        <button
          type="button"
          aria-expanded={unfolded}
          aria-controls={unfolded ? listId : undefined}
          onClick={() => setUnfolded((before) => !before)}
          className="flex w-full items-center gap-1.5 rounded py-0.5 text-left text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <Chevron aria-hidden className="h-3.5 w-3.5 shrink-0" />
          <span>
            {leads.length} leads from here
            {waiting > 0 && (
              <span className="text-rim-warm">
                , {waiting} {waiting === 1 ? "waits" : "wait"} for you
              </span>
            )}
          </span>
        </button>
      )}
      {(!folds || unfolded) && (
        <ul id={listId} className="max-h-40 overflow-y-auto">
          {leads.map((lead) => (
            <LeadRow key={lead.sessionKey} lead={lead} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** One lead: its title, team and status, and the button that opens its session. */
function LeadRow({ lead }: { lead: OfferedLead }) {
  const { sessionKey } = lead;
  const name = showInvisibleCharacters(lead.title);
  const status = memberStatusOf(lead.status);
  const action = lead.status === "waiting" ? "Answer" : "Open";
  return (
    <li className="flex items-center gap-x-2 py-0.5">
      <SquareTerminal aria-hidden className="h-3.5 w-3.5 shrink-0 text-rim-accent" />
      <span title={name} className="min-w-0 truncate text-rim-text">
        {name}
      </span>
      <span className="min-w-0 flex-1 truncate text-rim-text-muted">
        {showInvisibleCharacters(lead.teamName)}
      </span>
      <StatusDot status={status} />
      <StatusWord text={statusWord({ key: sessionKey, status }, true)} status={status} />
      <BackgroundCount sessionKey={sessionKey} />
      <Button
        type="button"
        size="sm"
        variant={action === "Answer" ? "primary" : "secondary"}
        aria-label={`${action} ${name}`}
        onClick={() => openAgentSession(sessionKey)}
      >
        {action}
      </Button>
      {lead.status === "failed" && (
        <button
          type="button"
          aria-label={`Dismiss ${name}`}
          title="Dismiss"
          onClick={() => dismissAgentSession(sessionKey)}
          className="shrink-0 rounded p-0.5 text-rim-text-muted hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}

/**
 * The leads, by session key, whose present wait for the person a strip already knows of, so that the
 * strips of a channel and of its thread say it once.
 */
const knownWaits = new Set<string>();

/**
 * What to read out when a lead starts to wait for the person: its name, once for each wait, and
 * nothing for a wait that began before the strip showed the lead.
 */
function useWaitAnnouncement(leads: readonly OfferedLead[]): string {
  const [announced, setAnnounced] = useState("");
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const begun: string[] = [];
    for (const { sessionKey, status, title } of leads) {
      const seenBefore = seen.current.has(sessionKey);
      seen.current.add(sessionKey);
      if (status !== "waiting") {
        knownWaits.delete(sessionKey);
      } else if (!knownWaits.has(sessionKey)) {
        knownWaits.add(sessionKey);
        if (seenBefore) begun.push(`${showInvisibleCharacters(title)} waits for you.`);
      }
    }
    if (begun.length > 0) setAnnounced(begun.join(" "));
    else if (!leads.some(({ status }) => status === "waiting")) setAnnounced("");
  }, [leads]);
  return announced;
}
