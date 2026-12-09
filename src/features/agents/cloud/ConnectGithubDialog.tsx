import { useId, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { ExternalLink } from "../../auth/components/ExternalLink";
import { connectGithub, type GithubAccount } from "./cloudAgentsIpc";
import { failureOf, failureText } from "./cloudErrors";

/** Where GitHub makes a fine-grained token. */
export const GITHUB_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

/** What connecting says when it fails. */
function connectFailureText(error: unknown): string {
  const failure = failureOf(error);
  if (failure.kind === "token_rejected") return "GitHub didn't accept this token.";
  if (failure.kind === "network") return "Couldn't reach GitHub.";
  return failureText(failure);
}

/**
 * Connects GitHub Copilot's cloud agent with a fine-grained token the person makes on GitHub.
 * The token goes to the desktop app, which checks it with GitHub and keeps it in the vault; the
 * field is cleared whatever the answer.
 */
export function ConnectGithubDialog({
  onConnected,
  onClose,
}: {
  onConnected: (account: GithubAccount) => void;
  onClose: () => void;
}) {
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const errorId = useId();

  const save = () => {
    const value = token.trim();
    if (value === "" || pending) return;
    setToken("");
    setPending(true);
    setError(null);
    connectGithub(value)
      .then((account) => {
        setPending(false);
        onConnected(account);
      })
      .catch((failure: unknown) => {
        setPending(false);
        setError(connectFailureText(failure));
      });
  };

  return (
    <Dialog
      open
      title="Connect GitHub Copilot"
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
          Copilot&apos;s cloud agent works with your GitHub account. You need a Copilot plan that
          includes it.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-rim-text">
          <li>
            <ExternalLink
              href={GITHUB_TOKEN_URL}
              className="text-rim-accent underline-offset-2 hover:underline"
            >
              Create a fine-grained token on GitHub ↗
            </ExternalLink>{" "}
            for the repositories you want to use.
          </li>
          <li>
            Give it the repository permission <strong>Agent tasks: Read and write</strong>.
          </li>
          <li>
            <label htmlFor={fieldId}>Paste it here:</label>
          </li>
        </ol>
        <div className="space-y-1">
          <input
            id={fieldId}
            type="password"
            aria-label="GitHub token"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2 font-mono text-sm text-rim-text focus:border-rim-accent focus:outline-none"
          />
          <p className="text-xs text-rim-text-faint">
            Kept in this computer&apos;s vault. RIM sends it only to api.github.com.
          </p>
          {error && (
            <p id={errorId} role="alert" className="text-sm text-rim-danger">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={pending} disabled={token.trim() === "" || pending}>
            Check and save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
