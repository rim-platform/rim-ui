/**
 * Every request to the app's own server goes through here. The web app is served by that
 * server and sends its cookies with a plain `fetch`. The desktop app's page runs on its own
 * origin, another site than the server, where a webview may refuse the session cookie (WKWebView
 * on macOS does), so its requests and its WebSocket travel through the Tauri side, which keeps
 * the server's cookies in its own jar (`src-tauri/src/relay/home.rs`). On the desktop only the
 * server's `/api` (and below) and its discovery document can be reached this way.
 */

import { Channel, invoke, isTauri } from "@tauri-apps/api/core";

import { logger } from "../logger";
import { BridgedSocket, type SocketEvent, type SocketLink } from "./bridgedSocket";
import { getApiOrigin } from "./config";

/** The header carrying a request's URL, method and headers to `home_fetch`. */
const ARGS_HEADER = "x-rim-args";

/** Statuses whose answer has no body. */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

/** The base the Tauri side was last pointed at, and that call. */
let opened: { base: string; promise: Promise<void> } | null = null;

/** The last `home_clear` call; requests wait for it, so a new session is never cleared. */
let clearing: Promise<unknown> = Promise.resolve();

/**
 * Point the Tauri side at `base` once; every request and socket to that base waits for it.
 *
 * @param base - The API base, {@link getApiOrigin}.
 * @returns A promise that settles once the Tauri side talks to `base`.
 */
function openHome(base: string): Promise<void> {
  if (opened?.base === base) return opened.promise;
  const promise = invoke<null>("home_open", { apiBase: base }).then(() => undefined);
  const entry = { base, promise };
  opened = entry;
  promise.catch(() => {
    if (opened === entry) opened = null;
  });
  return promise;
}

/**
 * Whether `url` is one the app's server answers with its session: `<base>/api`, a path below
 * it, or `<base>/.well-known/rim-server`.
 *
 * @param url - The absolute URL of the request.
 * @param base - The API base, {@link getApiOrigin}.
 */
export function isServerUrl(url: string, base: string = getApiOrigin()): boolean {
  let target: URL;
  let home: URL;
  try {
    target = new URL(url);
    home = new URL(base);
  } catch {
    return false;
  }
  if (target.origin !== home.origin || target.username || target.password) return false;
  const prefix = home.pathname.replace(/\/+$/, "");
  const path = target.pathname;
  return (
    path === `${prefix}/api` ||
    path.startsWith(`${prefix}/api/`) ||
    path === `${prefix}/.well-known/rim-server`
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The message of a rejected command: an `Error`'s, a Tauri error object's, or the value. */
function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

/** `parts` joined into one array. */
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A form field or file name as `multipart/form-data` quotes it. */
function quotedName(name: string): string {
  return name.replace(/"/g, "%22").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** `form` encoded as `multipart/form-data`, as a browser encodes it, with its content type. */
async function multipart(form: FormData): Promise<{ bytes: Uint8Array; type: string }> {
  const random = crypto.getRandomValues(new Uint8Array(12));
  const boundary = `----RimFormBoundary${Array.from(random, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, value] of form.entries()) {
    const disposition = `--${boundary}\r\nContent-Disposition: form-data; name="${quotedName(name)}"`;
    if (typeof value === "string") {
      const normalized = value.replace(/\r\n|\r|\n/g, "\r\n");
      parts.push(text.encode(`${disposition}\r\n\r\n${normalized}\r\n`));
    } else {
      const type = value.type || "application/octet-stream";
      parts.push(
        text.encode(
          `${disposition}; filename="${quotedName(value.name)}"\r\nContent-Type: ${type}\r\n\r\n`,
        ),
      );
      parts.push(new Uint8Array(await value.arrayBuffer()));
      parts.push(text.encode("\r\n"));
    }
  }
  parts.push(text.encode(`--${boundary}--\r\n`));
  return { bytes: concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}

/**
 * The bytes of a request body, and the content type `fetch` would give it (a FormData's
 * boundary, a Blob's type, `text/plain` for a string) when the request names none.
 */
async function bodyBytes(body: BodyInit | null | undefined, headers: Headers): Promise<Uint8Array> {
  let bytes: Uint8Array;
  let type: string | null = null;
  if (body === null || body === undefined) {
    return new Uint8Array(0);
  } else if (typeof body === "string") {
    bytes = new TextEncoder().encode(body);
    type = "text/plain;charset=UTF-8";
  } else if (body instanceof FormData) {
    ({ bytes, type } = await multipart(body));
  } else if (body instanceof Blob) {
    bytes = new Uint8Array(await body.arrayBuffer());
    type = body.type || null;
  } else if (body instanceof URLSearchParams) {
    bytes = new TextEncoder().encode(body.toString());
    type = "application/x-www-form-urlencoded;charset=UTF-8";
  } else if (body instanceof ArrayBuffer) {
    bytes = new Uint8Array(body.slice(0));
  } else if (ArrayBuffer.isView(body)) {
    bytes = new Uint8Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  } else {
    bytes = new Uint8Array(await new Response(body).arrayBuffer());
  }
  if (type && !headers.has("content-type")) headers.set("content-type", type);
  return bytes;
}

/** The head `home_fetch` answers before the body. */
interface FetchHead {
  status: number;
  headers: [string, string][];
}

/**
 * The request through the Tauri side, rebuilt as a `Response`.
 *
 * @throws TypeError, as `fetch` does for a network failure, when the URL is not the server's,
 *   the Tauri side refuses the request or the server cannot be reached.
 */
async function desktopFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const base = getApiOrigin();
  const request = input instanceof Request ? input : null;
  const raw = request ? request.url : input instanceof URL ? input.href : String(input);
  let url: string;
  try {
    url = new URL(raw, `${base}/`).href;
  } catch {
    throw new TypeError(`Not a request to this app's server: ${raw}`);
  }
  if (!isServerUrl(url, base)) throw new TypeError(`Not a request to this app's server: ${url}`);
  const signal = init?.signal ?? request?.signal ?? null;
  if (signal?.aborted) throw abortError(signal);

  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers ?? request?.headers);
  const body =
    init?.body !== undefined
      ? await bodyBytes(init.body, headers)
      : request && request.body !== null
        ? new Uint8Array(await request.arrayBuffer())
        : new Uint8Array(0);

  const call = (async () => {
    await clearing;
    await openHome(base);
    const args = JSON.stringify({ url, method, headers: [...headers] });
    return invoke<ArrayBuffer>("home_fetch", body, {
      headers: { [ARGS_HEADER]: toBase64Url(new TextEncoder().encode(args)) },
    });
  })();
  // An aborted request's answer is dropped when it arrives.
  call.catch(() => undefined);
  let answer: ArrayBuffer;
  try {
    answer = signal
      ? await Promise.race([
          call,
          new Promise<never>((_, reject) => {
            signal.addEventListener("abort", () => reject(abortError(signal)), { once: true });
          }),
        ])
      : await call;
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new TypeError(errorMessage(err), { cause: err });
  }

  const bytes = new Uint8Array(answer);
  const headLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headLength))) as FetchHead;
  const noBody = method === "HEAD" || NULL_BODY_STATUSES.has(head.status);
  return new Response(noBody ? null : bytes.slice(4 + headLength), {
    status: head.status,
    headers: head.headers,
  });
}

/**
 * `fetch` for a request to the app's own server, with its session. On the web a plain `fetch`
 * with the cookies; on the desktop through the Tauri side, which refuses (with a `TypeError`)
 * any URL outside the server's `/api` and its discovery document. On the desktop redirects are
 * answered, not followed, and the init's `cache`, `credentials`, `mode`, `redirect` and
 * `referrerPolicy` do not apply.
 *
 * @param input - The request or its URL; a relative URL is resolved against the API base.
 * @param init - The request's method, headers, body and abort signal.
 * @returns The server's answer.
 */
export function serverFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (isTauri()) return desktopFetch(input, init);
  return fetch(input, { ...init, credentials: "include" });
}

/**
 * Forget the session with the app's server on the desktop: the Tauri side's jar empties and
 * the session it kept is deleted. Does nothing on the web, where the server's sign-out answer
 * clears the browser's cookies.
 */
export async function clearServerSession(): Promise<void> {
  if (!isTauri()) return;
  const call = invoke<null>("home_clear");
  clearing = call.catch(() => undefined);
  try {
    await call;
  } catch (err) {
    logger.warn("[RIM:session] clearing the kept session failed:", errorMessage(err));
  }
}

/** The commands behind a socket to the app's server at `url`. */
function homeLink(url: string): SocketLink {
  return {
    open: async (protocol, onEvent) => {
      await clearing;
      await openHome(getApiOrigin());
      const channel = new Channel<SocketEvent>();
      channel.onmessage = onEvent;
      return invoke<number>("home_socket_open", { url, protocol, onEvent: channel });
    },
    send: async (socketId, data) => {
      await invoke("home_socket_send", { socketId, data });
    },
    close: async (socketId, code, reason) => {
      await invoke("home_socket_close", {
        socketId,
        code: code ?? null,
        reason: reason ?? null,
      });
    },
  };
}

/**
 * The desktop's WebSocket to the app's server for `graphql-ws`: the Tauri side opens it with
 * the session cookie from its jar.
 */
export class HomeSocket extends BridgedSocket {
  constructor(url: string, protocol?: string | string[]) {
    super(url, protocol, homeLink(url));
  }
}

/**
 * The WebSocket constructor `graphql-ws` uses for the app's server, chosen at each connection:
 * a {@link HomeSocket} on the desktop, the browser's `WebSocket` on the web.
 */
export class ServerSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  constructor(url: string, protocol?: string | string[]) {
    return isTauri() ? new HomeSocket(url, protocol) : new WebSocket(url, protocol);
  }
}

/** Forget which base the Tauri side was pointed at (tests). */
export function resetServerFetchForTests(): void {
  opened = null;
  clearing = Promise.resolve();
}
