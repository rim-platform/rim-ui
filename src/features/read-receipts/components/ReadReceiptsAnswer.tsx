import { Button } from "../../../shared/ui/Button";
import { useSaveReadReceipts } from "../hooks/useSaveReadReceipts";

/** The two answers of someone who has not chosen yet whether to use read receipts. */
export function ReadReceiptsAnswer() {
  const { save, isSaving } = useSaveReadReceipts();
  return (
    <div className="flex shrink-0 gap-2">
      <Button variant="secondary" size="sm" disabled={isSaving} onClick={() => save(false)}>
        Turn off
      </Button>
      <Button size="sm" disabled={isSaving} onClick={() => save(true)}>
        Got it
      </Button>
    </div>
  );
}
