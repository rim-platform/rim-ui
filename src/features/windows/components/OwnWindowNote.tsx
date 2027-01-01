import { focusPageSoon } from "../../../shell/navigation/focusPage";
import { Button } from "../../../shared/ui/Button";
import { closeSmallWindow, focusSmallWindow } from "../runtime/smallWindows";
import { BRING_BACK, SHOW_WINDOW } from "../runtime/windowWords";

/**
 * What the main window says in place of something that is in a window of its own, with both ways
 * to it.
 *
 * @param what - What is in the window, as "This chat".
 * @param windowId - The window's id.
 */
export function OwnWindowNote({ what, windowId }: { what: string; windowId: string }) {
  const bringBack = () => {
    closeSmallWindow(windowId);
    focusPageSoon();
  };
  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-5 sm:px-6">
      <h1 className="text-sm font-medium text-rim-text">{what} is in its own window</h1>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => focusSmallWindow(windowId)}>
          {SHOW_WINDOW}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={bringBack}>
          {BRING_BACK}
        </Button>
      </div>
    </div>
  );
}
