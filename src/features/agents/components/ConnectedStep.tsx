import { useId, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { copyToClipboard } from "../../../shared/ui/contextMenu/menuActions";
import { TOOL_SETUPS } from "../runtime/connectSnippets";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";

/** The label of the switch that lets agents connect, as Settings > Agents names it. */
export const BRIDGE_SWITCH_LABEL = "Let agents on this computer connect";

/** What the once-only screen says about keeping the token. */
export const TOKEN_WARNING =
  "The token is saved in that tool's settings file. Any program running as you can read it. RIM won't show it again. If you lose it, disconnect this agent and connect again.";

/** What the token reads as until the person shows it. */
const HIDDEN_TOKEN = "•".repeat(24);

/** A value in a box, with a Copy button that copies `copy` and then calls `onCopy`. */
function CopyBox({
  label,
  copyLabel,
  shown,
  copy,
  multiline = false,
  extra,
  onCopy,
}: {
  label: string;
  /** The Copy button's accessible name. */
  copyLabel: string;
  shown: string;
  copy: string;
  multiline?: boolean;
  extra?: React.ReactNode;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-start gap-2">
      <pre
        aria-label={label}
        className={cn(
          "min-w-0 flex-1 overflow-x-auto rounded-lg border border-rim-line bg-rim-void px-3 py-2 font-mono text-xs text-rim-text",
          multiline ? "whitespace-pre" : "whitespace-pre-wrap break-all",
        )}
      >
        {shown}
      </pre>
      <div className="flex shrink-0 flex-col gap-1">
        {extra}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={copyLabel}
          onClick={() => {
            copyToClipboard(copy);
            onCopy?.();
          }}
        >
          Copy
        </Button>
      </div>
    </div>
  );
}

/**
 * The address, the token behind Show, and each tool's setup, shown once for an agent the person
 * runs themselves.
 *
 * @param name - What the agent is called in RIM.
 * @param token - The plain token, which RIM does not keep.
 * @param address - The bridge's address.
 * @param toolId - The id of the setup tab to open first, from `TOOL_SETUPS`; the first tab
 *   when it names none.
 * @param single - Shows only the setup of `toolId`, without tabs, when it names one.
 * @param onTokenOut - Called when the token is shown or copied, alone or in a setup.
 * @param afterToken - Shown under the token.
 */
export function ConnectedStep({
  name,
  token,
  address,
  toolId,
  single = false,
  onTokenOut,
  afterToken,
}: {
  name: string;
  token: string;
  address: string;
  toolId?: string;
  single?: boolean;
  onTokenOut?: () => void;
  afterToken?: React.ReactNode;
}) {
  const [showToken, setShowToken] = useState(false);
  const [tab, setTab] = useState(() =>
    Math.max(
      0,
      TOOL_SETUPS.findIndex((setup) => setup.id === toolId),
    ),
  );
  const tabsRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const shownToken = showToken ? token : HIDDEN_TOKEN;
  const setup = TOOL_SETUPS[tab];
  const alone = single && TOOL_SETUPS.some((candidate) => candidate.id === toolId);

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = TOOL_SETUPS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? tab === last
          ? 0
          : tab + 1
        : event.key === "ArrowLeft"
          ? tab === 0
            ? last
            : tab - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setTab(next);
    tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="space-y-4">
      <p className="break-words text-sm text-rim-text">
        Give “{showInvisibleCharacters(name)}” this address and token. It can read nothing until you
        choose what.
      </p>

      <div className="space-y-1">
        <div className="text-xs font-medium uppercase tracking-wider text-rim-text-faint">
          Address
        </div>
        <CopyBox label="Address" copyLabel="Copy address" shown={address} copy={address} />
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium uppercase tracking-wider text-rim-text-faint">
          Token
        </div>
        <CopyBox
          label="Token"
          copyLabel="Copy token"
          shown={shownToken}
          copy={token}
          onCopy={onTokenOut}
          extra={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-pressed={showToken}
              onClick={() => {
                if (!showToken) onTokenOut?.();
                setShowToken((shown) => !shown);
              }}
            >
              {showToken ? "Hide" : "Show"}
            </Button>
          }
        />
        {afterToken}
      </div>

      {alone ? (
        <div className="space-y-2">
          <p className="text-[13px] text-rim-text-muted">{setup.where}</p>
          <CopyBox
            label={`${setup.label} setup`}
            copyLabel={`Copy ${setup.label} setup`}
            shown={setup.snippet(address, shownToken)}
            copy={setup.snippet(address, token)}
            multiline
            onCopy={onTokenOut}
          />
        </div>
      ) : (
        <div>
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Setup for your tool"
            onKeyDown={moveTab}
            className="flex flex-wrap gap-1 border-b border-rim-line"
          >
            {TOOL_SETUPS.map((candidate, index) => (
              <button
                key={candidate.id}
                type="button"
                role="tab"
                id={`${baseId}-tab-${candidate.id}`}
                aria-selected={index === tab}
                aria-controls={`${baseId}-panel`}
                tabIndex={index === tab ? 0 : -1}
                onClick={() => setTab(index)}
                className={cn(
                  "-mb-px rounded-t-md border-b-2 px-2.5 py-1.5 text-xs transition-colors",
                  index === tab
                    ? "border-rim-accent text-rim-text"
                    : "border-transparent text-rim-text-muted hover:text-rim-text",
                )}
              >
                {candidate.label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${baseId}-panel`}
            aria-labelledby={`${baseId}-tab-${setup.id}`}
            className="space-y-2 pt-3"
          >
            <p className="text-[13px] text-rim-text-muted">{setup.where}</p>
            <CopyBox
              label={`${setup.label} setup`}
              copyLabel={`Copy ${setup.label} setup`}
              shown={setup.snippet(address, shownToken)}
              copy={setup.snippet(address, token)}
              multiline
              onCopy={onTokenOut}
            />
          </div>
        </div>
      )}

      <p
        role="note"
        className="rounded-lg border border-rim-warm/30 bg-rim-warm/10 px-3 py-2 text-sm text-rim-text"
      >
        {TOKEN_WARNING}
      </p>
      <p className="text-[13px] text-rim-text-muted">
        Connection fails? The tool must use streamable HTTP. RIM doesn&apos;t serve the older SSE
        transport.
      </p>
    </div>
  );
}
