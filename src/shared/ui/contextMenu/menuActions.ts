import { toast } from "../../toast";
import { activeAppWindow } from "../../utils/appWindows";
import type { DropdownMenuItem } from "../DropdownMenu";
import { isSafeLinkUrl } from "../markdown/safeUrl";

/**
 * Copies `text` to the clipboard and says whether it worked. It goes through the window the
 * person is in, since a webview lets only a focused page write.
 *
 * @param copied - What the toast says once it is copied.
 */
export function copyToClipboard(text: string, copied = "Copied to clipboard"): void {
  const clipboard = activeAppWindow().win.navigator.clipboard as Clipboard | undefined;
  if (!clipboard) {
    toast.error("The clipboard is not available");
    return;
  }
  clipboard.writeText(text).then(
    () => toast.success(copied),
    () => toast.error("Could not copy to the clipboard"),
  );
}

/** Opens a link outside the app: the system browser on the desktop, a new tab on the web. */
export function openExternalUrl(url: string): void {
  import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(url))
    .catch(() => window.open(url, "_blank", "noopener,noreferrer"));
}

/**
 * Follows `href` as a click on a link would, through a detached anchor: opened in a new
 * window, or saved as `download` when that is given.
 */
export function followLink(href: string, download?: string): void {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  if (download !== undefined) anchor.download = download;
  anchor.click();
}

/**
 * The menu of a link: Open link and Copy link address.
 *
 * @returns No items when the link may not be opened, which leaves the right click to the
 *   element around it.
 */
export function linkMenuItems(href: string): DropdownMenuItem[] {
  if (!isSafeLinkUrl(href)) return [];
  return [
    { id: "open-link", label: "Open link", onSelect: () => openExternalUrl(href) },
    { id: "copy-link", label: "Copy link address", onSelect: () => copyToClipboard(href) },
  ];
}
