import { useEffect, useState } from "react";

import { detectPlatform } from "../../../core/runtime/runtime";
import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import {
  checkGithub,
  claudeRoutines,
  CLOUD_DESKTOP_ONLY,
  disconnectGithub,
  githubAccount,
  removeClaudeRoutine,
  type ClaudeRoutine,
  type GithubAccount,
} from "./cloudAgentsIpc";
import { failureOf, failureText } from "./cloudErrors";
import { ClaudeRoutineDialog } from "./ClaudeRoutineDialog";
import { ConnectGithubDialog } from "./ConnectGithubDialog";
import { resumeCloudTaskPolling } from "./useCloudTaskPolling";

/** The id of the section's heading, which Settings can scroll to. */
export const CLOUD_AGENTS_HEADING_ID = "cloud-agents-heading";

/** What the section says when a call fails, as one line. */
function errorLine(error: unknown): string {
  return failureText(failureOf(error));
}

/**
 * Settings > Agents, Cloud agents: connecting GitHub Copilot's cloud agent with a token, and the
 * Claude Code routines RIM can start. Tokens go to the desktop app's vault and never reach the
 * webview again.
 */
export function CloudAgentsSection() {
  if (detectPlatform() !== "desktop") {
    return (
      <div className="space-y-1">
        <CloudAgentsHeading />
        <p className="text-sm text-rim-text-muted">{CLOUD_DESKTOP_ONLY}</p>
      </div>
    );
  }
  return <CloudAgentsList />;
}

/** A provider's row: its status dot, name, buttons, and what is under them. */
function ProviderRow({
  name,
  connected,
  actions,
  children,
}: {
  name: string;
  connected: boolean;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="rounded-lg border border-rim-line bg-rim-panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden="true"
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            connected ? "bg-rim-success" : "bg-rim-text-faint",
          )}
        />
        <span className="min-w-0 flex-1 text-sm font-medium text-rim-text">{name}</span>
        <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
      </div>
      <div className="mt-1 space-y-1 text-sm text-rim-text-muted">{children}</div>
    </li>
  );
}

function CloudAgentsList() {
  const [account, setAccount] = useState<GithubAccount | null | undefined>(undefined);
  const [checkedNow, setCheckedNow] = useState(false);
  const [checking, setChecking] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [routines, setRoutines] = useState<ClaudeRoutine[] | null>(null);
  const [routinesError, setRoutinesError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [removingGithub, setRemovingGithub] = useState(false);
  const [editing, setEditing] = useState<ClaudeRoutine | "new" | null>(null);
  const [removingRoutine, setRemovingRoutine] = useState<ClaudeRoutine | null>(null);

  const loadRoutines = () => {
    claudeRoutines()
      .then((list) => {
        setRoutines(list);
        setRoutinesError(null);
      })
      .catch((error: unknown) => setRoutinesError(errorLine(error)));
  };

  useEffect(() => {
    let live = true;
    githubAccount()
      .then((current) => {
        if (live) setAccount(current);
      })
      .catch((error: unknown) => {
        if (!live) return;
        setAccount(null);
        setGithubError(errorLine(error));
      });
    claudeRoutines()
      .then((list) => {
        if (live) setRoutines(list);
      })
      .catch((error: unknown) => {
        if (live) setRoutinesError(errorLine(error));
      });
    return () => {
      live = false;
    };
  }, []);

  const check = () => {
    setChecking(true);
    setGithubError(null);
    setCheckedNow(false);
    checkGithub()
      .then((current) => {
        setAccount(current);
        setCheckedNow(true);
      })
      .catch((error: unknown) => setGithubError(errorLine(error)))
      .finally(() => setChecking(false));
  };

  const login = account ? showInvisibleCharacters(account.login) : "";

  return (
    <section aria-labelledby={CLOUD_AGENTS_HEADING_ID} className="space-y-3">
      <div>
        <CloudAgentsHeading id={CLOUD_AGENTS_HEADING_ID} />
        <p className="mt-1 text-sm text-rim-text-muted">
          Agents that work on your repositories in their providers&apos; clouds, with your account
          there. Tokens stay in this computer&apos;s vault and never reach a RIM server.
        </p>
      </div>

      <ul aria-label="Cloud agents" className="space-y-2">
        <ProviderRow
          name="GitHub Copilot"
          connected={Boolean(account)}
          actions={
            account ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={checking}
                  onClick={check}
                >
                  Check
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-rim-danger"
                  aria-label="Remove the GitHub token"
                  onClick={() => setRemovingGithub(true)}
                >
                  Remove
                </Button>
              </>
            ) : (
              account === null && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setConnecting(true)}
                >
                  Connect…
                </Button>
              )
            )
          }
        >
          {account ? (
            <p className="break-words">
              <span className="text-rim-success">Connected as {login}</span>
              {checkedNow && <span className="text-rim-text-faint"> · checked just now</span>}
            </p>
          ) : (
            <p>Copilot&apos;s cloud agent works on your repositories and can open pull requests.</p>
          )}
          {githubError && (
            <p role="alert" className="break-words text-rim-danger">
              {githubError}
            </p>
          )}
        </ProviderRow>

        <ProviderRow
          name="Claude Code"
          connected={(routines?.length ?? 0) > 0}
          actions={
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditing("new")}>
              Add a routine…
            </Button>
          }
        >
          <p>
            Starts routines you made at claude.ai/code. RIM can start them but can&apos;t see their
            progress.
          </p>
          {routinesError && (
            <p role="alert" className="break-words text-rim-danger">
              {routinesError}
            </p>
          )}
          {routines && routines.length > 0 && (
            <ul aria-label="Claude Code routines" className="divide-y divide-rim-line pt-1">
              {routines.map((routine) => {
                const name = showInvisibleCharacters(routine.name);
                return (
                  <li
                    key={routine.id}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5"
                  >
                    <span className="min-w-0 flex-1 break-words text-rim-text">
                      {name}
                      {routine.repos.trim() !== "" && (
                        <span className="text-xs text-rim-text-faint">
                          {" "}
                          · {showInvisibleCharacters(routine.repos)}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${name}`}
                        onClick={() => setEditing(routine)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-rim-danger"
                        aria-label={`Remove ${name}`}
                        onClick={() => setRemovingRoutine(routine)}
                      >
                        Remove
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </ProviderRow>
      </ul>

      {connecting && (
        <ConnectGithubDialog
          onConnected={(connected) => {
            setConnecting(false);
            setAccount(connected);
            setGithubError(null);
            setCheckedNow(true);
            resumeCloudTaskPolling();
          }}
          onClose={() => setConnecting(false)}
        />
      )}

      {removingGithub && (
        <ConfirmActionDialog
          title="Remove the GitHub token?"
          description="RIM forgets the token on this computer. Tasks already started keep running on GitHub."
          confirmLabel="Remove"
          danger
          onConfirm={() => {
            setRemovingGithub(false);
            disconnectGithub()
              .then(() => {
                setAccount(null);
                setCheckedNow(false);
                setGithubError(null);
              })
              .catch((error: unknown) => setGithubError(errorLine(error)));
          }}
          onClose={() => setRemovingGithub(false)}
        />
      )}

      {editing && (
        <ClaudeRoutineDialog
          routine={editing === "new" ? null : editing}
          onSaved={() => {
            setEditing(null);
            loadRoutines();
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {removingRoutine && (
        <ConfirmActionDialog
          title={`Remove ${showInvisibleCharacters(removingRoutine.name)}?`}
          description="RIM forgets the routine's trigger and token on this computer. The routine itself stays at claude.ai."
          confirmLabel="Remove"
          danger
          onConfirm={() => {
            const { id } = removingRoutine;
            setRemovingRoutine(null);
            removeClaudeRoutine(id)
              .then(loadRoutines)
              .catch((error: unknown) => setRoutinesError(errorLine(error)));
          }}
          onClose={() => setRemovingRoutine(null)}
        />
      )}
    </section>
  );
}

/** The section title; Settings search jumps to it. */
function CloudAgentsHeading({ id }: { id?: string }) {
  return (
    <h3
      id={id}
      data-settings-anchor="agents.cloud-agents"
      className="text-base font-semibold text-rim-text"
    >
      Cloud agents
    </h3>
  );
}
