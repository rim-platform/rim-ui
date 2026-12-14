import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import {
  CLAUDE_CODE_WRITE_CANCELLED,
  claudeCodeAddRim,
  claudeCodeProbe,
  type ClaudeCodeProbe,
  type ClaudeCodeWrite,
} from "../acp/agentRunner";
import { mintToken } from "../runtime/pairing";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";

/** How long the step waits for Claude Code to connect before it says it hasn't. */
const CLAUDE_CODE_WAIT_MS = 2 * 60 * 1000;

/** What the probe found, or why it failed. */
type Probe =
  | { kind: "checking" }
  | { kind: "failed"; message: string }
  | { kind: "found"; found: ClaudeCodeProbe };

/** Where the write is. */
type Write =
  | { kind: "idle" }
  | { kind: "writing" }
  | { kind: "refused"; message: string }
  | { kind: "cancelled" }
  | { kind: "written"; written: ClaudeCodeWrite; replaced: boolean; since: number };

/** The message of a rejected call, or `fallback`. */
function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message !== "" ? caught.message : fallback;
}

/** `ms` as minutes and seconds, `0:42`. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The line that says what the probe found, when RIM can add the server. */
function foundLine(found: ClaudeCodeProbe, path: string): string {
  return found.configExists
    ? `Found Claude Code's command line and its settings, ${path}.`
    : `Found Claude Code's command line. Its settings file, ${path}, isn't there yet.`;
}

/** The agent whose token a write moved into Claude Code's settings. */
export interface UpdatedAgent {
  agentId: string;
  name: string;
  token: string;
}

/**
 * The Connect step's offer to add RIM to Claude Code's settings file for the person, above the
 * manual setup. It looks for Claude Code once, says what it found, writes the `rim` server after
 * the system dialog, then waits for the agent to connect and goes on when it does. Without
 * Claude Code's command line it offers only the manual setup and letting RIM start it, since
 * Claude Code inside the Claude app may not read that settings file.
 *
 * @param address - The bridge's address.
 * @param token - The agent's plain token, the one the manual setup shows.
 * @param agentId - The agent the token belongs to.
 * @param updateTarget - A connected Claude Code agent that updating a `rim` server at `address`
 *   gives a new token to, keeping its grants, in place of the agent `agentId`.
 * @param onUpdatedAgent - Called with `updateTarget` and its new token once that was written.
 * @param onWritten - Called with the agent's id once its token was written to Claude Code's
 *   settings.
 * @param onRimStarts - Switches to letting RIM start Claude Code; no such button without it.
 * @param onOffering - Called with whether the offer to add the server, or the wait after it,
 *   is showing.
 * @param onConnected - Goes on once the agent has connected after the write.
 * @param note - Shown under the wait once the token was written.
 * @param manual - The manual setup, shown under "Do it by hand".
 */
export function ClaudeCodeAutoAdd({
  address,
  token,
  agentId,
  updateTarget,
  onUpdatedAgent,
  onWritten,
  onRimStarts,
  onOffering,
  onConnected,
  note,
  manual,
}: {
  address: string;
  token: string;
  agentId: string;
  updateTarget?: ConnectedAgent;
  onUpdatedAgent?: (updated: UpdatedAgent) => void;
  onWritten?: (agentId: string) => void;
  onRimStarts?: () => void;
  onOffering?: (offering: boolean) => void;
  onConnected: () => void;
  note?: React.ReactNode;
  manual: React.ReactNode;
}) {
  const [probe, setProbe] = useState<Probe>({ kind: "checking" });
  const [write, setWrite] = useState<Write>({ kind: "idle" });
  const [manualOpen, setManualOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);
  const live = useRef(true);
  const wentOn = useRef(false);
  const connected = useConnectedAgentsStore((s) => {
    const agent = s.agents.find((item) => item.id === agentId);
    return agent?.lastSeenAt !== undefined && agent.setupPending !== true;
  });

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  /** Shows the probe's answer, opening the manual setup when RIM can't add the server. */
  const showFound = useCallback((found: ClaudeCodeProbe) => {
    setProbe({ kind: "found", found });
    const offered =
      found.configPath !== null && found.readable && (found.rimEntry !== null || found.cliFound);
    if (!offered) setManualOpen(true);
  }, []);

  useEffect(() => {
    claudeCodeProbe().then(
      (found) => {
        if (live.current) showFound(found);
      },
      (caught: unknown) => {
        if (!live.current) return;
        setProbe({
          kind: "failed",
          message: messageOf(caught, "RIM couldn't look for Claude Code."),
        });
        setManualOpen(true);
      },
    );
  }, [showFound]);

  const since = write.kind === "written" ? write.since : null;
  const waiting = since !== null;
  const elapsed = since === null ? 0 : now - since;
  const timedOut = waiting && elapsed >= CLAUDE_CODE_WAIT_MS;

  // Ticks the waiting clock each second; at the time limit it stops and opens the manual setup.
  useEffect(() => {
    if (since === null || connected) return;
    const timer = setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at - since >= CLAUDE_CODE_WAIT_MS) {
        clearInterval(timer);
        setManualOpen(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [since, connected]);

  useEffect(() => {
    if (waiting && connected && !wentOn.current) {
      wentOn.current = true;
      onConnected();
    }
  }, [waiting, connected, onConnected]);

  const rimEntry = probe.kind === "found" ? probe.found.rimEntry : null;
  const target = rimEntry !== null && rimEntry.url === address ? updateTarget : undefined;

  const add = async (replace: boolean) => {
    if (write.kind === "writing") return;
    setWrite({ kind: "writing" });
    const moving = replace ? target : undefined;
    try {
      const minted = moving ? await mintToken() : null;
      const written = await claudeCodeAddRim(address, minted?.token ?? token, replace);
      if (moving && minted) {
        const rotated = await useConnectedAgentsStore.getState().rotateToken(moving.id, minted);
        if (rotated === null) {
          throw new Error(`${moving.name} was removed meanwhile. Update it again.`);
        }
        onUpdatedAgent?.({ agentId: moving.id, name: moving.name, token: rotated });
      }
      onWritten?.(moving?.id ?? agentId);
      if (!live.current) return;
      const since = Date.now();
      setNow(since);
      setWrite({ kind: "written", written, replaced: replace, since });
    } catch (caught) {
      if (!live.current) return;
      const message = messageOf(caught, "RIM couldn't change Claude Code's settings.");
      if (message === CLAUDE_CODE_WRITE_CANCELLED) {
        setWrite({ kind: "cancelled" });
      } else {
        setWrite({ kind: "refused", message });
        setManualOpen(true);
      }
    }
  };

  const checkAgain = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const found = await claudeCodeProbe();
      if (!live.current) return;
      if (write.kind === "written" && found.rimEntry?.url === address) {
        const since = Date.now();
        setNow(since);
        setWrite({ ...write, since });
      } else {
        setWrite({ kind: "idle" });
        showFound(found);
      }
    } catch (caught) {
      if (!live.current) return;
      setWrite({ kind: "idle" });
      setProbe({
        kind: "failed",
        message: messageOf(caught, "RIM couldn't look for Claude Code."),
      });
    } finally {
      if (live.current) setChecking(false);
    }
  };

  let offer: React.ReactNode;
  let offering = false;
  if (write.kind === "written") {
    offering = !timedOut;
    const { written, replaced } = write;
    const did = replaced
      ? `Updated rim in ${written.configPath}.`
      : `Added rim to ${written.configPath}.`;
    offer = (
      <div className="space-y-2">
        <p role="status" className="break-words text-sm text-rim-success">
          {did}
          {written.backupPath !== null && ` A copy of the old file is ${written.backupPath}.`}
        </p>
        <p className="text-sm text-rim-text">
          Now start or restart Claude Code; a session that&apos;s already open won&apos;t see it.
        </p>
        {timedOut ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="min-w-0 flex-[1_1_12rem] text-sm text-rim-warm">
              Claude Code hasn&apos;t connected yet.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              isLoading={checking}
              disabled={checking}
              onClick={() => void checkAgain()}
            >
              Check again
            </Button>
          </div>
        ) : (
          <p className="text-sm text-rim-text-muted">Waiting for Claude Code… {clock(elapsed)}</p>
        )}
        {note}
      </div>
    );
  } else if (probe.kind === "checking") {
    offer = <p className="text-sm text-rim-text-muted">Looking for Claude Code…</p>;
  } else if (probe.kind === "failed") {
    offer = (
      <p role="alert" className="text-sm text-rim-danger">
        {probe.message}
      </p>
    );
  } else {
    const { found } = probe;
    const path = found.configPath;
    const busy = write.kind === "writing";
    const outcome =
      write.kind === "refused" ? (
        <p role="alert" className="break-words text-sm text-rim-danger">
          {write.message}
        </p>
      ) : write.kind === "cancelled" ? (
        <p role="status" className="text-sm text-rim-text-muted">
          You said no, so nothing was changed.
        </p>
      ) : null;
    if (path === null) {
      offer = (
        <p className="text-sm text-rim-text">
          RIM can&apos;t tell where Claude Code keeps its settings.
        </p>
      );
    } else if (!found.readable) {
      offer = (
        <p className="break-words text-sm text-rim-text">
          RIM can&apos;t read {path}, so it won&apos;t change it.
        </p>
      );
    } else if (found.rimEntry !== null) {
      offering = true;
      const { url } = found.rimEntry;
      offer = (
        <div className="space-y-2">
          <p className="break-words text-sm text-rim-text">
            {url === null
              ? "Claude Code already has a server called rim that isn't RIM's. Updating it replaces that server."
              : target
                ? `Claude Code already has a rim server (${url}). Updating it gives ${target.name} a new token; it keeps what it can read.`
                : `Claude Code already has a rim server (${url}).`}
          </p>
          <Button
            type="button"
            size="sm"
            isLoading={busy}
            disabled={busy}
            onClick={() => void add(true)}
          >
            Update it
          </Button>
          {outcome}
        </div>
      );
    } else if (!found.cliFound) {
      offer = (
        <div className="space-y-2">
          <p className="text-sm text-rim-text">
            RIM didn&apos;t find Claude Code&apos;s command line. If you use Claude Code inside the
            Claude app, choose RIM starts it instead.
          </p>
          {onRimStarts && (
            <Button type="button" size="sm" variant="secondary" onClick={onRimStarts}>
              Let RIM start it
            </Button>
          )}
        </div>
      );
    } else {
      offering = true;
      offer = (
        <div className="space-y-2">
          <p className="break-words text-sm text-rim-text">{foundLine(found, path)}</p>
          <Button
            type="button"
            size="sm"
            isLoading={busy}
            disabled={busy}
            onClick={() => void add(false)}
          >
            Add it to Claude Code for me
          </Button>
          <p className="text-[13px] text-rim-text-muted">
            RIM writes the entry and keeps a backup, you start or restart Claude Code, and this step
            waits for it.
          </p>
          {outcome}
        </div>
      );
    }
  }

  useEffect(() => {
    onOffering?.(offering);
  }, [offering, onOffering]);
  useEffect(() => () => onOffering?.(false), [onOffering]);

  return (
    <div className="space-y-4">
      {offer}
      <details
        open={manualOpen}
        onToggle={(event) => setManualOpen(event.currentTarget.open)}
        className="rounded-lg border border-rim-line"
      >
        <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent">
          Do it by hand
        </summary>
        <div className="border-t border-rim-line px-3 py-3">{manual}</div>
      </details>
    </div>
  );
}
