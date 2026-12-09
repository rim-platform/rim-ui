/**
 * A `WebSocket` for `graphql-ws` whose bytes travel through the Tauri side, which opens the
 * socket with the session cookie of the server it reaches. The webview never holds that cookie.
 */

/** What a socket held by the Tauri side reports. */
export type SocketEvent =
  | { kind: "open"; protocol: string }
  | { kind: "message"; data: string }
  | { kind: "close"; code: number; reason: string }
  | { kind: "error"; message: string };

/** The Tauri commands behind one bridged socket. */
export interface SocketLink {
  /** Open the socket in `protocol`; resolves with the id that names it. */
  open(protocol: string, onEvent: (event: SocketEvent) => void): Promise<number>;
  send(socketId: number, data: string): Promise<void>;
  close(socketId: number, code?: number, reason?: string): Promise<void>;
}

interface MessageLike {
  data: string;
}

interface CloseLike {
  code: number;
  reason: string;
  wasClean: boolean;
}

/**
 * The part of the `WebSocket` interface `graphql-ws` uses, over a {@link SocketLink}. It opens
 * once both the link's open event and the socket id have arrived; frames sent before that wait.
 */
export class BridgedSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readyState: number = BridgedSocket.CONNECTING;
  protocol = "";
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: MessageLike) => void) | null = null;
  onclose: ((event: CloseLike) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  private readonly link: SocketLink | null;
  private id: number | null = null;
  private opened = false;
  private queue: string[] = [];

  /**
   * @param url - The URL the socket reports as its own.
   * @param protocol - The subprotocol to ask for; the first one of a list.
   * @param link - The commands that carry it, or `null` where none can, which closes it at once
   *   with `refusal` as the reason.
   * @param refusal - The close reason without a link.
   */
  constructor(
    url: string,
    protocol: string | string[] | undefined,
    link: SocketLink | null,
    refusal = "this app cannot open that connection",
  ) {
    this.url = url;
    this.link = link;
    const wanted = Array.isArray(protocol) ? protocol[0] : (protocol ?? "");
    if (!link) {
      queueMicrotask(() => this.closed(1006, refusal));
      return;
    }
    link
      .open(wanted, (event) => this.handle(event))
      .then((id) => {
        this.id = id;
        if (this.readyState === BridgedSocket.CLOSING || this.readyState === BridgedSocket.CLOSED) {
          void link.close(id);
          return;
        }
        if (this.opened) this.fireOpen();
      })
      .catch((err: unknown) => {
        this.onerror?.(err);
        this.closed(1006, errorMessage(err));
      });
  }

  private handle(event: SocketEvent): void {
    switch (event.kind) {
      case "open":
        this.protocol = event.protocol;
        this.opened = true;
        if (this.id !== null) this.fireOpen();
        return;
      case "message":
        if (this.readyState === BridgedSocket.OPEN) this.onmessage?.({ data: event.data });
        return;
      case "error":
        this.onerror?.(new Error(event.message));
        return;
      case "close":
        this.closed(event.code, event.reason);
        return;
    }
  }

  private fireOpen(): void {
    if (this.readyState !== BridgedSocket.CONNECTING) return;
    this.readyState = BridgedSocket.OPEN;
    this.onopen?.({});
    for (const data of this.queue.splice(0)) this.send(data);
  }

  private closed(code: number, reason: string): void {
    if (this.readyState === BridgedSocket.CLOSED) return;
    this.readyState = BridgedSocket.CLOSED;
    this.onclose?.({ code, reason, wasClean: code === 1000 });
  }

  send(data: string): void {
    if (this.readyState !== BridgedSocket.OPEN || this.id === null) {
      this.queue.push(data);
      return;
    }
    void this.link?.send(this.id, data).catch((err: unknown) => this.onerror?.(err));
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === BridgedSocket.CLOSED) return;
    this.readyState = BridgedSocket.CLOSING;
    if (this.id !== null) void this.link?.close(this.id, code, reason);
    this.closed(code ?? 1000, reason ?? "");
  }
}

/** The message of a rejected command: an `Error`'s, a Tauri error object's, or the value. */
function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}
