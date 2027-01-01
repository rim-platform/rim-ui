import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { Dialog } from "../../../shared/ui/Dialog";
import { InActiveWindow } from "../../../shared/ui/InActiveWindow";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { useShellStore } from "../../../shell/state/useShellStore";
import { OUTSIDE_AGENT_ARM_MS } from "../../agent/components/ConfirmCommandModal/confirmGuards";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { postAsUser } from "../../plugins/chat/appMessageService";
import { ToggleSwitch } from "../../settings/components/ToggleSwitch";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import {
  claudeRoutines,
  CLOUD_TEXT_LIMIT,
  fireClaudeRoutine,
  githubAccount,
  startGithubTask,
  type ClaudeRoutine,
  type GithubAccount,
} from "./cloudAgentsIpc";
import { failureOf, failureText, sendFailureText } from "./cloudErrors";
import type { CloudQuote } from "./cloudMessages";
import {
  buildCloudPrompt,
  firstLine,
  localStamp,
  parseRepository,
  providerName,
} from "./cloudPrompt";
import { notifyCloudTask } from "./cloudTaskNotices";
import { useCloudTasksStore, type CloudProvider, type CloudTask } from "./useCloudTasksStore";
import { useQuotedMessages, type QuotedMessages } from "./useQuotedMessages";
import {
  closeSendToCloud,
  useSendToCloudStore,
  type SendToCloudSubject,
} from "./useSendToCloudStore";

/** What the dialog says when no cloud agent is set up. */
export const NOTHING_SET_UP =
  "No cloud agent is set up yet. Connect GitHub Copilot or add a Claude Code routine once, then send tasks from any channel.";

/** What the warning says when the link couldn't be posted. */
export const LINK_NOT_POSTED = "The task started, but the link couldn't be posted.";

const INPUT =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text placeholder:text-rim-text-faint focus:border-rim-accent focus:outline-none";

const LABEL = "mb-1.5 block text-xs font-medium text-rim-text-muted";

/** The tallest the instruction grows, in lines. */
const INSTRUCTION_MAX_LINES = 8;

/** A number as the dialog writes it, "65,536". */
function count(value: number): string {
  return value.toLocaleString("en-US");
}

/** The length of a text as the desktop app counts it, in characters. */
function lengthOf(text: string): number {
  return Array.from(text).length;
}

/** The cloud agents set up on this computer, as the dialog reads them when it opens. */
type Setup =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "ready"; account: GithubAccount | null; routines: ClaudeRoutine[] };

/** Reads which cloud agents are set up. */
function useSetup(): Setup {
  const [setup, setSetup] = useState<Setup>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void Promise.allSettled([githubAccount(), claudeRoutines()]).then(([github, claude]) => {
      if (!live) return;
      if (github.status === "rejected" && claude.status === "rejected") {
        const failures = [failureOf(github.reason), failureOf(claude.reason)];
        if (failures.every((failure) => failure.kind === "vault" || failure.kind === "network")) {
          setSetup({ status: "failed", message: failureText(failures[0]) });
          return;
        }
      }
      setSetup({
        status: "ready",
        account: github.status === "fulfilled" ? github.value : null,
        routines: claude.status === "fulfilled" ? claude.value : [],
      });
    });
    return () => {
      live = false;
    };
  }, []);
  return setup;
}

/** Opens Settings > Agents, where cloud agents are set up, and closes the dialog. */
function openSettings(): void {
  closeSendToCloud();
  useShellStore.getState().setMainSurface({ kind: "settings", tab: "agents" });
}

/** The "Send to a cloud agent" dialog, while it is open. */
export function SendToCloudHost() {
  const open = useSendToCloudStore((s) => s.open);
  const subject = useSendToCloudStore((s) => s.subject);
  if (!open) return null;
  return (
    <InActiveWindow>
      <SendToCloudDialog subject={subject} />
    </InActiveWindow>
  );
}

/** Everything the person chose in the first step, kept while they review. */
interface Draft {
  provider: CloudProvider | null;
  repository: string;
  branch: string;
  routineId: string | null;
  instruction: string;
  createPullRequest: boolean;
  postLink: boolean;
}

/**
 * Hands a task to GitHub Copilot's cloud agent or a Claude Code routine in two steps: what to do
 * and which messages go with it, then the whole text exactly as it will be sent, with a warning
 * that names the provider and the people quoted.
 */
function SendToCloudDialog({ subject }: { subject: SendToCloudSubject | null }) {
  const setup = useSetup();
  const quoted = useQuotedMessages(subject);
  const [step, setStep] = useState<"compose" | "review">("compose");
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  if (setup.status !== "ready") {
    return (
      <Dialog open title="Send to a cloud agent" maxWidth="max-w-xl" onClose={closeSendToCloud}>
        <p
          className="text-sm text-rim-text-muted"
          role={setup.status === "failed" ? "alert" : undefined}
        >
          {setup.status === "failed" ? setup.message : "Reading what is set up…"}
        </p>
        <div className="mt-4 flex justify-end">
          <Button type="button" variant="secondary" onClick={closeSendToCloud}>
            Cancel
          </Button>
        </div>
      </Dialog>
    );
  }

  if (!setup.account && setup.routines.length === 0) {
    return (
      <Dialog open title="Send to a cloud agent" maxWidth="max-w-xl" onClose={closeSendToCloud}>
        <p className="text-sm text-rim-text-muted">{NOTHING_SET_UP}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={closeSendToCloud}>
            Cancel
          </Button>
          <Button type="button" onClick={openSettings}>
            Open Settings
          </Button>
        </div>
      </Dialog>
    );
  }

  const current = draft ?? initialDraft(subject, setup.account, setup.routines);
  const update = (patch: Partial<Draft>) => setDraft({ ...current, ...patch });
  const text = buildCloudPrompt({
    instruction: current.instruction,
    workspaceName: subject?.workspaceName ?? null,
    channelName: subject?.channelName ?? null,
    messages: quoted.quotes,
  });

  if (step === "review" && current.provider) {
    return (
      <ReviewStep
        subject={subject}
        draft={current}
        account={setup.account}
        routine={setup.routines.find((item) => item.id === current.routineId) ?? null}
        quotes={quoted.quotes}
        text={text}
        sending={sending}
        setSending={setSending}
        onBack={() => setStep("compose")}
      />
    );
  }

  return (
    <ComposeStep
      subject={subject}
      draft={current}
      update={update}
      account={setup.account}
      routines={setup.routines}
      quoted={quoted}
      text={text}
      onReview={() => setStep("review")}
    />
  );
}

/** What the first step starts with: where the channel's tasks went last time, else the first agent set up. */
function initialDraft(
  subject: SendToCloudSubject | null,
  account: GithubAccount | null,
  routines: ClaudeRoutine[],
): Draft {
  const remembered = subject
    ? useCloudTasksStore.getState().targetByChannel[subject.conversationId]
    : undefined;
  const usable = (provider: CloudProvider | undefined) =>
    provider === "github" ? account !== null : provider === "claude" && routines.length > 0;
  const provider: CloudProvider | null = usable(remembered?.provider)
    ? remembered!.provider
    : account
      ? "github"
      : routines.length > 0
        ? "claude"
        : null;
  const github = remembered?.provider === "github" ? remembered : undefined;
  const routineId =
    remembered?.provider === "claude" && routines.some((item) => item.id === remembered.routineId)
      ? (remembered.routineId ?? null)
      : (routines[0]?.id ?? null);
  return {
    provider,
    repository: github?.owner && github.repo ? `${github.owner}/${github.repo}` : "",
    branch: github?.baseRef ?? "",
    routineId,
    instruction: "",
    createPullRequest: true,
    postLink: false,
  };
}

/** The repository remembered for the channel, as `owner/repo`, or `null`. */
function rememberedRepository(subject: SendToCloudSubject | null): string | null {
  if (!subject) return null;
  const target = useCloudTasksStore.getState().targetByChannel[subject.conversationId];
  return target?.provider === "github" && target.owner && target.repo
    ? `${target.owner}/${target.repo}`
    : null;
}

interface ComposeProps {
  subject: SendToCloudSubject | null;
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  account: GithubAccount | null;
  routines: ClaudeRoutine[];
  quoted: QuotedMessages;
  text: string;
  onReview: () => void;
}

/** The first step: the agent, where it works, what to do, and the messages that go with it. */
function ComposeStep({
  subject,
  draft,
  update,
  account,
  routines,
  quoted,
  text,
  onReview,
}: ComposeProps) {
  const ids = {
    repo: useId(),
    branch: useId(),
    repoError: useId(),
    instruction: useId(),
    routine: useId(),
    postLink: useId(),
    postHint: useId(),
  };
  const [repoTouched, setRepoTouched] = useState(false);
  const { win } = useOwnWindow();
  const instructionRef = useRef<HTMLTextAreaElement>(null);
  const parsed = parseRepository(draft.repository);
  const length = lengthOf(text);
  const tooLong = length > CLOUD_TEXT_LIMIT;
  const channel = subject ? `#${showInvisibleCharacters(subject.channelName)}` : null;
  const fromMemory = draft.repository !== "" && draft.repository === rememberedRepository(subject);

  const ready =
    (draft.provider === "github"
      ? account !== null && parsed !== null
      : draft.provider === "claude" &&
        routines.some((routine) => routine.id === draft.routineId)) &&
    draft.instruction.trim() !== "" &&
    !tooLong;

  // Grows the instruction with its text, up to eight lines, again once fonts load or the
  // window changes width.
  useEffect(() => {
    const area = instructionRef.current;
    if (!area) return;
    const fit = () => {
      area.style.height = "auto";
      const line = parseFloat(getComputedStyle(area).lineHeight) || 20;
      const border = area.offsetHeight - area.clientHeight;
      const padding = 16;
      const tallest = line * INSTRUCTION_MAX_LINES + padding;
      area.style.height = `${Math.min(area.scrollHeight, tallest) + border}px`;
    };
    fit();
    let live = true;
    void win.document.fonts?.ready.then(() => {
      if (live) fit();
    });
    win.addEventListener("resize", fit);
    return () => {
      live = false;
      win.removeEventListener("resize", fit);
    };
  }, [draft.instruction, win]);

  return (
    <Dialog open title="Send to a cloud agent" maxWidth="max-w-xl" onClose={closeSendToCloud}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onReview();
        }}
      >
        <div className="-mx-1 max-h-[65vh] space-y-4 overflow-y-auto px-1 pb-1">
          <p className="text-sm text-rim-text-muted">
            It works on the repository in its own cloud, with your account there, and can open a
            pull request.
          </p>

          <AgentChoice
            provider={draft.provider}
            account={account}
            routines={routines}
            onChoose={(provider) => update({ provider })}
          />

          {draft.provider === "github" && (
            <div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <label htmlFor={ids.repo} className={LABEL}>
                    Repository
                  </label>
                  <input
                    id={ids.repo}
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="owner/repo"
                    value={draft.repository}
                    onChange={(event) => update({ repository: event.target.value })}
                    onBlur={() => setRepoTouched(true)}
                    aria-invalid={repoTouched && parsed === null}
                    aria-describedby={repoTouched && parsed === null ? ids.repoError : undefined}
                    className={cn(INPUT, "font-mono")}
                  />
                </div>
                <div className="min-w-0 sm:w-44">
                  <label htmlFor={ids.branch} className={LABEL}>
                    Branch
                  </label>
                  <input
                    id={ids.branch}
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Default branch"
                    value={draft.branch}
                    onChange={(event) => update({ branch: event.target.value })}
                    className={cn(INPUT, "font-mono")}
                  />
                </div>
              </div>
              {repoTouched && parsed === null && (
                <p id={ids.repoError} className="mt-1 text-xs text-rim-danger">
                  Write it as owner/repo.
                </p>
              )}
              {fromMemory && channel && (
                <p className="mt-1 text-xs text-rim-text-faint">
                  Remembered for {channel} on this computer.
                </p>
              )}
            </div>
          )}

          {draft.provider === "claude" && (
            <fieldset>
              <legend className={LABEL}>Routine</legend>
              <div className="space-y-1.5">
                {routines.map((routine) => (
                  <label
                    key={routine.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-rim-accent",
                      draft.routineId === routine.id
                        ? "border-rim-accent-strong bg-rim-card-running"
                        : "border-rim-line bg-rim-void",
                    )}
                  >
                    <input
                      type="radio"
                      name={ids.routine}
                      value={routine.id}
                      checked={draft.routineId === routine.id}
                      onChange={() => update({ routineId: routine.id })}
                      className="accent-rim-accent-strong"
                    />
                    <span className="min-w-0 break-words text-rim-text">
                      {showInvisibleCharacters(routine.name)}
                      {routine.repos.trim() !== "" && (
                        <span className="text-xs text-rim-text-faint">
                          {" "}
                          · {showInvisibleCharacters(routine.repos)}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div>
            <label htmlFor={ids.instruction} className={LABEL}>
              What should it do?
            </label>
            <textarea
              ref={instructionRef}
              id={ids.instruction}
              autoFocus
              required
              rows={3}
              value={draft.instruction}
              onChange={(event) => update({ instruction: event.target.value })}
              className={cn(INPUT, "resize-none leading-5")}
            />
            {subject && channel && <QuoteList quoted={quoted} channel={channel} />}
          </div>

          {draft.provider === "github" && (
            <div className="flex items-center gap-3">
              <ToggleSwitch
                checked={draft.createPullRequest}
                onChange={(createPullRequest) => update({ createPullRequest })}
                label="Open a pull request when it's done"
              />
              <span aria-hidden="true" className="text-sm text-rim-text">
                Open a pull request when it&apos;s done
              </span>
            </div>
          )}

          {subject && channel && (
            <div className="flex items-start gap-3">
              <input
                id={ids.postLink}
                type="checkbox"
                checked={draft.postLink}
                onChange={(event) => update({ postLink: event.target.checked })}
                aria-describedby={ids.postHint}
                className="mt-0.5 h-4 w-4 shrink-0 accent-rim-accent-strong"
              />
              <div className="min-w-0">
                <label htmlFor={ids.postLink} className="block text-sm text-rim-text">
                  Post a link in {channel} when it starts
                </label>
                <p id={ids.postHint} className="text-xs text-rim-text-faint">
                  Others in the channel see that you sent it and where.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rim-line pt-4">
          <p
            className={cn(
              "min-w-0 flex-[1_1_12rem] text-xs",
              tooLong ? "text-rim-danger" : "text-rim-text-faint",
            )}
            aria-live="polite"
          >
            {tooLong
              ? `Too long: ${count(length)} of ${count(CLOUD_TEXT_LIMIT)} characters. Remove some messages.`
              : "Next you'll see exactly what is sent."}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="secondary" onClick={closeSendToCloud}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              Review
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/** One agent the person can choose. */
interface AgentOption {
  provider: CloudProvider;
  name: string;
  /** "as login" or "2 routines", when it is set up. */
  detail: string | null;
}

/** The agent cards: a radio group of the providers, the ones not set up dimmed and linked to Settings. */
function AgentChoice({
  provider,
  account,
  routines,
  onChoose,
}: {
  provider: CloudProvider | null;
  account: GithubAccount | null;
  routines: ClaudeRoutine[];
  onChoose: (provider: CloudProvider) => void;
}) {
  const name = useId();
  const labelId = useId();
  const options: AgentOption[] = [
    {
      provider: "github",
      name: "GitHub Copilot",
      detail: account ? `as ${showInvisibleCharacters(account.login)}` : null,
    },
    {
      provider: "claude",
      name: "Claude Code",
      detail:
        routines.length === 0
          ? null
          : routines.length === 1
            ? "1 routine"
            : `${routines.length} routines`,
    },
  ];
  return (
    <div>
      <span id={labelId} className={LABEL}>
        Agent
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const setUp = option.detail !== null;
          const checked = provider === option.provider;
          return (
            <div
              key={option.provider}
              className={cn(
                "rounded-lg border px-3 py-2 text-sm",
                checked
                  ? "border-rim-accent-strong bg-rim-card-running"
                  : "border-rim-line bg-rim-void",
                !setUp && "opacity-60",
              )}
            >
              <label
                className={cn(
                  "flex items-center gap-2 font-medium text-rim-text",
                  setUp ? "cursor-pointer" : "cursor-not-allowed",
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={option.provider}
                  checked={checked}
                  disabled={!setUp}
                  onChange={() => onChoose(option.provider)}
                  className="sr-only peer"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-rim-accent",
                    setUp ? "bg-rim-success" : "bg-rim-line-strong",
                  )}
                />
                {option.name}
              </label>
              {setUp ? (
                <p className="mt-0.5 truncate text-xs text-rim-text-faint">{option.detail}</p>
              ) : (
                <button
                  type="button"
                  onClick={openSettings}
                  className="mt-0.5 text-xs text-rim-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                >
                  Set up in Settings
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The quoted messages: each removable, and earlier ones to add. */
function QuoteList({ quoted, channel }: { quoted: QuotedMessages; channel: string }) {
  const { quotes } = quoted;
  const header =
    quotes.length === 1
      ? `1 message from ${channel} goes with it`
      : `${quotes.length} messages from ${channel} go with it`;
  return (
    <div className="mt-2 rounded-lg border border-rim-line bg-rim-void">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rim-line px-3 py-1.5 text-xs text-rim-text-muted">
        <span>{quoted.loading ? "Reading the messages…" : header}</span>
        {quoted.canAddEarlier && (
          <button
            type="button"
            disabled={quoted.addingEarlier}
            onClick={quoted.addEarlier}
            className="text-rim-accent hover:underline disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {quoted.addingEarlier ? "Adding…" : "Add earlier messages"}
          </button>
        )}
      </div>
      {quoted.earlierError && (
        <p role="alert" className="px-3 py-1.5 text-xs text-rim-danger">
          {quoted.earlierError}
        </p>
      )}
      {quotes.length > 0 && (
        <ul
          aria-label="Messages that go with it"
          className="max-h-48 divide-y divide-rim-line overflow-y-auto"
        >
          {quotes.map((quote) => (
            <QuoteRow key={quote.id} quote={quote} onRemove={() => quoted.remove(quote.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function QuoteRow({ quote, onRemove }: { quote: CloudQuote; onRemove: () => void }) {
  const author = showInvisibleCharacters(quote.author);
  const shown = showInvisibleCharacters(quote.text.replace(/\s+/gu, " ").trim());
  return (
    <li className="flex items-center gap-2 px-3 py-1.5 text-xs">
      <span className="max-w-[40%] shrink-0 truncate font-semibold text-rim-text">{author}</span>
      <span
        title={showInvisibleCharacters(quote.text)}
        className="min-w-0 flex-1 truncate text-rim-text-muted"
      >
        {shown}
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${author}'s message from ${localStamp(quote.sentAt)}`}
        className="shrink-0 rounded px-1 text-rim-text-faint hover:text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
      >
        ✕
      </button>
    </li>
  );
}

/** "A", "A and B", "A, B and C", or "A, B and 3 others". */
function nameList(names: string[]): string {
  if (names.length <= 1) return names.join("");
  if (names.length > 3) return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

interface ReviewProps {
  subject: SendToCloudSubject | null;
  draft: Draft;
  account: GithubAccount | null;
  routine: ClaudeRoutine | null;
  quotes: CloudQuote[];
  text: string;
  sending: boolean;
  setSending: (sending: boolean) => void;
  onBack: () => void;
}

/** One line of the review's summary. */
function SummaryRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-rim-text-faint">{term}</dt>
      <dd className="min-w-0 break-words text-rim-text">{children}</dd>
    </>
  );
}

/** The last step: the whole text as it will be sent, who receives it, and Send. */
function ReviewStep({
  subject,
  draft,
  account,
  routine,
  quotes,
  text,
  sending,
  setSending,
  onBack,
}: ReviewProps) {
  const provider = draft.provider!;
  const github = provider === "github";
  const company = providerName(provider);
  const me = useAuthStore((s) => s.session?.userId ?? null);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repository = parseRepository(draft.repository);
  const repoLabel = repository ? `${repository.owner}/${repository.repo}` : null;
  const channel = subject ? `#${showInvisibleCharacters(subject.channelName)}` : null;

  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), OUTSIDE_AGENT_ARM_MS);
    return () => clearTimeout(timer);
  }, []);

  const others: string[] = [];
  const seen = new Set<string>();
  for (const quote of quotes) {
    if (quote.authorId === me || seen.has(quote.authorId)) continue;
    seen.add(quote.authorId);
    others.push(showInvisibleCharacters(quote.author));
  }

  const send = async () => {
    if (!armed || sending || (github ? !repository : !routine)) return;
    setSending(true);
    setError(null);
    const now = new Date().toISOString();
    const source = subject
      ? {
          workspaceId: subject.workspaceId,
          conversationId: subject.conversationId,
          name: subject.channelName,
        }
      : null;
    let task: CloudTask;
    try {
      if (github) {
        const info = await startGithubTask({
          owner: repository!.owner,
          repo: repository!.repo,
          prompt: text,
          baseRef: draft.branch.trim() === "" ? null : draft.branch.trim(),
          createPullRequest: draft.createPullRequest,
        });
        task = {
          key: `github:${info.id}`,
          provider,
          agentLabel: "GitHub Copilot",
          owner: repository!.owner,
          repo: repository!.repo,
          routineId: null,
          taskId: info.id,
          link: info.htmlUrl,
          firstLine: firstLine(draft.instruction),
          channel: source,
          createdAt: now,
          updatedAt: now,
          state: info.state,
          pullRequestOpened: info.pullRequestOpened,
          errorMessage: info.errorMessage,
        };
      } else {
        const chosen = routine!;
        const session = await fireClaudeRoutine(chosen.id, text);
        task = {
          key: `claude:${session.sessionId}`,
          provider,
          agentLabel: `Claude Code · ${chosen.name}`,
          owner: null,
          repo: null,
          routineId: chosen.id,
          taskId: session.sessionId,
          link: session.sessionUrl,
          firstLine: firstLine(draft.instruction),
          channel: source,
          createdAt: now,
          updatedAt: now,
          state: "started",
          pullRequestOpened: false,
          errorMessage: null,
        };
      }
    } catch (failure) {
      setSending(false);
      setError(sendFailureText(failureOf(failure), provider, repoLabel));
      return;
    }

    const store = useCloudTasksStore.getState();
    store.upsert(task);
    if (subject) {
      store.rememberTarget(
        subject.conversationId,
        github && repository
          ? {
              provider,
              owner: repository.owner,
              repo: repository.repo,
              baseRef: draft.branch.trim() === "" ? null : draft.branch.trim(),
            }
          : { provider, routineId: task.routineId ?? undefined },
      );
      if (draft.postLink) {
        const body = `Sent to ${task.agentLabel}: ${task.firstLine}${task.link ? `\n${task.link}` : ""}`;
        postAsUser({
          workspaceId: subject.workspaceId,
          conversationId: subject.conversationId,
          body,
          threadId: null,
          encrypted: false,
        }).catch(() => toast.warning(LINK_NOT_POSTED));
      }
    }
    notifyCloudTask({ kind: "sent", task });
    setSending(false);
    closeSendToCloud();
  };

  return (
    <Dialog
      open
      title={github ? "Send this to GitHub Copilot?" : "Send this to Claude Code?"}
      maxWidth="max-w-xl"
      persistent={sending}
      onClose={closeSendToCloud}
    >
      <div className="-mx-1 max-h-[65vh] space-y-3 overflow-y-auto px-1 pb-1">
        <div
          role="note"
          className="rounded-lg border border-rim-card-confirm-line bg-rim-card-confirm px-3 py-2 text-sm text-rim-text"
        >
          {others.length > 0 ? (
            <>
              <strong className="font-semibold text-rim-warm">This text goes to {company}</strong>,
              including what {nameList(others)} wrote. RIM can&apos;t take it back, and what{" "}
              {company} does with it is up to them.
            </>
          ) : (
            <>
              <strong className="font-semibold text-rim-warm">This text goes to {company}.</strong>{" "}
              RIM can&apos;t take it back.
            </>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-rim-card-denied-line bg-rim-card-denied px-3 py-2 text-sm text-rim-danger"
          >
            {error}
          </p>
        )}

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          <SummaryRow term="Agent">
            {github
              ? `GitHub Copilot, as ${account ? showInvisibleCharacters(account.login) : ""}`
              : "Claude Code"}
          </SummaryRow>
          {github ? (
            <SummaryRow term="Repository">
              <span className="font-mono">
                {repoLabel} · {draft.branch.trim() === "" ? "default branch" : draft.branch.trim()}
              </span>
            </SummaryRow>
          ) : (
            <SummaryRow term="Routine">
              {routine ? showInvisibleCharacters(routine.name) : ""}
            </SummaryRow>
          )}
          {github && (
            <SummaryRow term="When done">
              {draft.createPullRequest ? "Opens a pull request" : "Leaves the changes on a branch"}
            </SummaryRow>
          )}
          {channel && (
            <SummaryRow term={`In ${channel}`}>
              {draft.postLink ? "Posts a link" : "Nothing is posted"}
            </SummaryRow>
          )}
        </dl>

        <div>
          <pre
            tabIndex={0}
            aria-label="Text that will be sent"
            className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-rim-line bg-rim-void px-3 py-2 font-mono text-xs leading-relaxed text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
          >
            {showInvisibleCharacters(text)}
          </pre>
          <p className="mt-1 text-xs text-rim-text-faint">{count(lengthOf(text))} characters.</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rim-line pt-4">
        <Button type="button" variant="ghost" disabled={sending} onClick={onBack}>
          Back
        </Button>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            autoFocus
            disabled={sending}
            onClick={closeSendToCloud}
          >
            Cancel
          </Button>
          <Button type="button" disabled={!armed} isLoading={sending} onClick={() => void send()}>
            {error ? "Try again" : github ? "Send to Copilot" : "Send to Claude"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
