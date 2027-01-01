/**
 * The desktop app's window labelled `label`, or the one this page is in when left out.
 *
 * @returns The window, or `null` when the app has none with that label.
 */
export async function appWindow(label: string | undefined) {
  const { getCurrentWindow, Window } = await import("@tauri-apps/api/window");
  return label === undefined ? getCurrentWindow() : Window.getByLabel(label);
}
