import { useMyReadReceipts } from "../api/readReceipts";
import { ReadReceiptsAnswer } from "./ReadReceiptsAnswer";

/**
 * Above the composer of a one-to-one DM until the person answers it once: says that others will
 * see what they have read, and lets them turn that off. Nothing is sent before an answer.
 */
export function ReadReceiptsNotice() {
  const { data: choice } = useMyReadReceipts();
  if (choice !== "unanswered") return null;
  return (
    <section
      aria-label="Read messages"
      className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-rim-line bg-rim-panel-soft px-3 py-2 text-xs text-rim-text"
    >
      <p role="status" className="min-w-0 flex-1 basis-60">
        New: two blue ticks mean a message was read. People you message one to one will see them for
        you.
      </p>
      <ReadReceiptsAnswer />
    </section>
  );
}
