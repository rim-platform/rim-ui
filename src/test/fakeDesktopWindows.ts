/**
 * The desktop app's side of small windows for tests. A test mocks `@tauri-apps/api/window` and
 * `@tauri-apps/api/event` with {@link fakeWindowModule} and {@link fakeEventModule}, and opens
 * windows with the helpers of `fakeSmallWindows`. It imports nothing of the app, whose modules
 * the mocks load it from.
 */

/** What the app was asked to do with a window, in order, such as `small-1 close`. */
export const asked: string[] = [];

/** The labels of the small windows the desktop app has. */
export const labels = new Set<string>();
const listeners = new Map<string, Set<() => void>>();

/** Tells the listeners of `event` on the window labelled `label`; `false` when it has none. */
function emit(event: string, label: string): boolean {
  const told = [...(listeners.get(`${event} ${label}`) ?? [])];
  for (const listener of told) listener();
  return told.length > 0;
}

/** The desktop app's window labelled `label` goes away without asking the page. */
export function destroyWindow(label: string): void {
  labels.delete(label);
  emit("tauri://destroyed", label);
}

/** The person closes the window labelled `label`, which is left to the page when it listens. */
export function requestClose(label: string): void {
  if (!emit("tauri://close-requested", label)) destroyWindow(label);
}

function nativeWindow(label: string) {
  const note = (what: string) => () => {
    asked.push(`${label} ${what}`);
    return Promise.resolve();
  };
  return {
    minimize: note("minimize"),
    toggleMaximize: note("toggleMaximize"),
    unminimize: note("unminimize"),
    show: note("show"),
    setFocus: note("setFocus"),
    close: () => {
      asked.push(`${label} close`);
      requestClose(label);
      return Promise.resolve();
    },
    destroy: () => {
      asked.push(`${label} destroy`);
      destroyWindow(label);
      return Promise.resolve();
    },
  };
}

/** `@tauri-apps/api/window`, as far as the page uses it. */
export const fakeWindowModule = {
  getCurrentWindow: () => nativeWindow("main"),
  Window: {
    getByLabel: (label: string) => Promise.resolve(labels.has(label) ? nativeWindow(label) : null),
  },
};

/** `@tauri-apps/api/event`, which reports windows that close. */
export const fakeEventModule = {
  listen: (event: string, callback: () => void, options?: { target?: { label: string } }) => {
    const label = options?.target?.label;
    if (label === undefined) return Promise.resolve(() => {});
    const key = `${event} ${label}`;
    const told = listeners.get(key) ?? new Set();
    listeners.set(key, told.add(callback));
    return Promise.resolve(() => told.delete(callback));
  },
};

/** Forgets every window and what was asked. */
export function forgetDesktopWindows(): void {
  asked.length = 0;
  labels.clear();
  listeners.clear();
}
