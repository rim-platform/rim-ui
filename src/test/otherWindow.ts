/** A second window for tests: an iframe's, whose document and DOM classes are its own. */

const frames: HTMLIFrameElement[] = [];

/** Opens another window, empty and the size of an iframe, until {@link removeOtherWindows}. */
export function otherWindow(): Window {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frames.push(frame);
  const win = frame.contentWindow;
  if (!win) throw new Error("the iframe has no window");
  return win;
}

/** Removes every window {@link otherWindow} opened. */
export function removeOtherWindows(): void {
  for (const frame of frames.splice(0)) frame.remove();
}
