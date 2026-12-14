/** What the cloud agent screens say when a call to a provider fails. */

import { CloudAgentError, type CloudAgentFailure } from "./cloudAgentsIpc";
import { providerName } from "./cloudPrompt";
import type { CloudProvider } from "./useCloudTasksStore";

/** The failure a call threw, or a network failure carrying its text for anything else. */
export function failureOf(error: unknown): CloudAgentFailure {
  if (error instanceof CloudAgentError) return error.failure;
  return { kind: "network", message: error instanceof Error ? error.message : String(error) };
}

/** The failure's own message, or a short sentence for one without any. */
export function failureText(failure: CloudAgentFailure): string {
  switch (failure.kind) {
    case "not_configured":
      return "It isn't set up.";
    case "token_rejected":
      return "The token was rejected.";
    case "not_found":
      return "It wasn't found.";
    case "rate_limited":
      return "Too many requests for now. Try again later.";
    case "too_long":
      return `Too long: the limit is ${failure.limit.toLocaleString("en-US")} characters.`;
    case "provider":
      return failure.message || `The provider answered with an error (${failure.status}).`;
    default:
      return failure.message;
  }
}

/**
 * What the review step says when sending failed.
 *
 * @param repository - `owner/repo` for a Copilot task, else `null`.
 */
export function sendFailureText(
  failure: CloudAgentFailure,
  provider: CloudProvider,
  repository: string | null,
): string {
  const company = providerName(provider);
  const repo = repository ?? "the repository";
  switch (failure.kind) {
    case "token_rejected":
      return provider === "github"
        ? "GitHub rejected the token. Connect Copilot again in Settings."
        : "Anthropic rejected the routine's token. Add the routine again in Settings.";
    case "forbidden": {
      const base = `GitHub refused it. Copilot's cloud agent isn't available for ${repo} with this token: check your Copilot plan and the token's repositories.`;
      return provider === "github"
        ? failure.message
          ? `${base} ${failure.message}`
          : base
        : `Anthropic refused it.${failure.message ? ` ${failure.message}` : ""}`;
    }
    case "not_found":
      return provider === "github"
        ? `GitHub can't find ${repo}, or the token can't see it.`
        : "This routine no longer exists at claude.ai.";
    case "invalid":
      return provider === "github"
        ? `GitHub refused the task: ${failure.message || "no reason given"}.`
        : `Anthropic refused it: ${failure.message || "the routine may be paused"}.`;
    case "rate_limited":
      return failure.retryAfterSecs !== null && failure.retryAfterSecs > 0
        ? `Too many tasks for now. Try again in ${Math.ceil(failure.retryAfterSecs / 60)} minutes.`
        : "Too many tasks for now. Try again later.";
    case "network":
      return `Couldn't reach ${company}. Check the connection and try again.`;
    case "provider":
      return `${company} answered with an error (${failure.status}).`;
    case "too_long":
      return "Too long: the limit is 65,536 characters.";
    case "bad_input":
      return failure.message;
    case "not_configured":
      return "This agent isn't set up any more. Set it up again in Settings.";
    case "vault":
      return `RIM couldn't read the token on this computer: ${failure.message}`;
  }
}
