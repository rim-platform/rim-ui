import { MoreInfo } from "../../../shared/ui/MoreInfo";
import { ToggleSwitch } from "../../settings/components/ToggleSwitch";
import { useMessageDisplaySettingsStore } from "../state/useMessageDisplaySettingsStore";

/** Device-local choices for how messages render. */
export function MessageDisplaySettings() {
  const showInlineMedia = useMessageDisplaySettingsStore((s) => s.showInlineMedia);
  const setShowInlineMedia = useMessageDisplaySettingsStore((s) => s.setShowInlineMedia);

  const markReadByHand = useMessageDisplaySettingsStore((s) => s.markReadByHand);
  const setMarkReadByHand = useMessageDisplaySettingsStore((s) => s.setMarkReadByHand);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Messages</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          How messages look and count as read, on this device only.
        </p>
      </div>
      <section aria-labelledby="message-media-heading">
        <h3
          data-settings-anchor="messages.media"
          id="message-media-heading"
          className="text-sm font-semibold text-rim-text"
        >
          Media
        </h3>
        <div className="mt-2 rounded-lg border border-rim-line bg-rim-panel px-4">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-rim-text">Show inline media</div>
              <div className="text-xs text-rim-text-muted">
                Off shows file chips and links instead, and loads nothing from other sites.
              </div>
            </div>
            <ToggleSwitch
              checked={showInlineMedia}
              onChange={setShowInlineMedia}
              label="Show inline media"
            />
          </div>
        </div>
      </section>
      <section aria-labelledby="message-unread-heading">
        <h3
          data-settings-anchor="messages.unread"
          id="message-unread-heading"
          className="text-sm font-semibold text-rim-text"
        >
          Unread
        </h3>
        <div className="mt-2 rounded-lg border border-rim-line bg-rim-panel px-4">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-rim-text">Only when I mark it read</div>
              <div className="text-xs text-rim-text-muted">
                Conversations stay unread until you mark them.
              </div>
            </div>
            <ToggleSwitch
              checked={markReadByHand}
              onChange={setMarkReadByHand}
              label="Only when I mark it read"
            />
          </div>
        </div>
        <div className="mt-2">
          <MoreInfo>
            <p>
              Conversations stay unread even after you read to the end. This needs a server that
              keeps read markers: on an older one, reading still marks them.
            </p>
          </MoreInfo>
        </div>
      </section>
    </div>
  );
}
