import { useId } from "react";

import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { MoreInfo } from "../../../shared/ui/MoreInfo";
import { ToggleSwitch } from "../../settings/components/ToggleSwitch";
import { useMyReadReceipts } from "../api/readReceipts";
import { useSaveReadReceipts } from "../hooks/useSaveReadReceipts";
import { ReadReceiptsAnswer } from "./ReadReceiptsAnswer";

const ROW_LABEL = "Show when messages are read";

/**
 * Settings → Direct messages → Read messages: the person's one choice for every one-to-one DM.
 * Someone who has not chosen yet gets the notice's two answers instead of a switch. Nothing on a
 * server without read receipts.
 */
export function ReadReceiptsSetting() {
  const headingId = useId();
  const { data: choice, isError, error } = useMyReadReceipts();
  const { save, isSaving } = useSaveReadReceipts();
  const failed = isError && choice === undefined;

  if (choice === "unsupported" || (choice === undefined && !failed)) return null;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3
        id={headingId}
        data-settings-anchor="direct-messages.read"
        className="text-sm font-semibold text-rim-text"
      >
        Read messages
      </h3>
      {failed ? (
        <p role="alert" className="text-sm text-rim-danger">
          {graphqlErrorMessage(error, "Could not load this setting.")}
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-4 rounded-lg border border-rim-line bg-rim-panel px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-rim-text">{ROW_LABEL}</p>
              <p className="text-xs text-rim-text-muted">
                Two blue ticks mean a message was read. With this off, you and the people you
                message see one tick, even after reading.
              </p>
            </div>
            {choice === "unanswered" ? (
              <ReadReceiptsAnswer />
            ) : (
              <ToggleSwitch
                checked={choice === "on"}
                onChange={save}
                label={ROW_LABEL}
                disabled={isSaving}
              />
            )}
          </div>
          <MoreInfo>
            <p>
              Turning this off leaves the blue ticks others already have. After you turn it on
              again, the next one also covers messages you read in the meantime.
            </p>
          </MoreInfo>
        </>
      )}
    </section>
  );
}
