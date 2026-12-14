import { useId, useState, type ReactNode } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { saveClaudeRoutine, type ClaudeRoutine } from "./cloudAgentsIpc";
import { failureOf, failureText } from "./cloudErrors";
import { isTriggerUrl, TRIGGER_URL_ERROR } from "./cloudPrompt";

const INPUT =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text focus:border-rim-accent focus:outline-none read-only:text-rim-text-muted";

function Field({
  label,
  id,
  children,
  note,
}: {
  label: string;
  id: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-rim-text-muted">
        {label}
      </label>
      {children}
      {note}
    </div>
  );
}

/**
 * Adds a Claude Code routine RIM can start, or changes the name, repositories or token of one
 * that is saved. Its URL and token go to the desktop app's vault; the URL can't be changed, so a
 * new trigger is a new routine.
 *
 * @param routine - The routine to change, or `null` to add one.
 */
export function ClaudeRoutineDialog({
  routine,
  onSaved,
  onClose,
}: {
  routine: ClaudeRoutine | null;
  onSaved: (routine: ClaudeRoutine) => void;
  onClose: () => void;
}) {
  const editing = routine !== null;
  const [name, setName] = useState(routine?.name ?? "");
  const [repos, setRepos] = useState(routine?.repos ?? "");
  const [url, setUrl] = useState("");
  const [urlTouched, setUrlTouched] = useState(false);
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), repos: useId(), url: useId(), token: useId(), urlError: useId() };

  const urlOk = editing || isTriggerUrl(url);
  const ready = name.trim() !== "" && urlOk && (editing || token.trim() !== "") && !pending;

  const save = () => {
    if (!ready) return;
    setPending(true);
    setError(null);
    saveClaudeRoutine({
      id: routine?.id ?? null,
      name: name.trim(),
      repos: repos.trim(),
      url: editing ? null : url.trim(),
      token: token.trim() === "" ? null : token.trim(),
    })
      .then((saved) => {
        setPending(false);
        setToken("");
        onSaved(saved);
      })
      .catch((failure: unknown) => {
        setPending(false);
        setError(failureText(failureOf(failure)));
      });
  };

  const showUrlError = !editing && urlTouched && url.trim() !== "" && !urlOk;

  return (
    <Dialog
      open
      title={
        editing ? `Change ${showInvisibleCharacters(routine.name)}` : "Add a Claude Code routine"
      }
      maxWidth="max-w-lg"
      persistent={pending}
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <p className="text-sm text-rim-text-muted">
          Make the routine at claude.ai/code/routines first, with its prompt and repositories. Then
          add an API trigger and copy its URL and token.
        </p>
        <Field label="Name in RIM" id={ids.name}>
          <input
            id={ids.name}
            type="text"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Repositories (shown only to you, as a reminder)" id={ids.repos}>
          <input
            id={ids.repos}
            type="text"
            maxLength={200}
            value={repos}
            onChange={(event) => setRepos(event.target.value)}
            className={INPUT}
          />
        </Field>
        <Field
          label="Trigger URL"
          id={ids.url}
          note={
            showUrlError && (
              <p id={ids.urlError} className="text-xs text-rim-danger">
                {TRIGGER_URL_ERROR}
              </p>
            )
          }
        >
          <input
            id={ids.url}
            type="text"
            readOnly={editing}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              editing ? undefined : "https://api.anthropic.com/v1/claude_code/routines/trig_…/fire"
            }
            value={
              editing ? `https://api.anthropic.com/v1/claude_code/routines/${routine.id}/fire` : url
            }
            onChange={(event) => setUrl(event.target.value)}
            onBlur={() => setUrlTouched(true)}
            aria-invalid={showUrlError}
            aria-describedby={showUrlError ? ids.urlError : undefined}
            className={`${INPUT} font-mono text-xs`}
          />
        </Field>
        <Field label="Token" id={ids.token}>
          <input
            id={ids.token}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={editing ? "Unchanged" : undefined}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            className={`${INPUT} font-mono`}
          />
        </Field>
        <p className="text-xs text-rim-text-faint">
          Starting a routine uses your Claude plan. Up to 30 starts an hour per routine.
        </p>
        {error && (
          <p role="alert" className="text-sm text-rim-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={pending} disabled={!ready}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
