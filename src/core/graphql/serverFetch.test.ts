import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const desktop = vi.hoisted(() => ({ value: false }));
const base = vi.hoisted(() => ({ value: "https://relay.example" }));
const invoke = vi.hoisted(() => vi.fn());
const channels = vi.hoisted(() => [] as { onmessage: (event: unknown) => void }[]);

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => desktop.value,
  invoke,
  Channel: class {
    onmessage: (event: unknown) => void = () => undefined;
    constructor() {
      channels.push(this);
    }
  },
}));

vi.mock("./config", () => ({
  getApiOrigin: () => base.value,
}));

import { homeAnswer, homeArgs } from "../../test/homeFetch";
import {
  HomeSocket,
  ServerSocket,
  clearServerSession,
  isServerUrl,
  resetServerFetchForTests,
  serverFetch,
} from "./serverFetch";

/** The calls of `command`, each with its arguments and options. */
function callsOf(command: string): unknown[][] {
  return invoke.mock.calls.filter(([name]) => name === command);
}

function answering(answer: ArrayBuffer = homeAnswer(200)) {
  invoke.mockImplementation(async (command: string) => (command === "home_fetch" ? answer : null));
}

beforeEach(() => {
  desktop.value = true;
  base.value = "https://relay.example";
  invoke.mockReset();
  channels.length = 0;
  resetServerFetchForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isServerUrl", () => {
  it("names the API, the paths below it and the discovery document of the base", () => {
    const prefixed = "https://api.example/rim";
    expect(isServerUrl("https://api.example/rim/api", prefixed)).toBe(true);
    expect(isServerUrl("https://api.example/rim/api/files/upload", prefixed)).toBe(true);
    expect(isServerUrl("https://api.example/rim/.well-known/rim-server", prefixed)).toBe(true);
    expect(isServerUrl("https://api.example/api", prefixed)).toBe(false);
    expect(isServerUrl("https://api.example/rim/apix", prefixed)).toBe(false);
    expect(isServerUrl("https://api.example/rim/api/../admin", prefixed)).toBe(false);
    expect(isServerUrl("https://other.example/rim/api", prefixed)).toBe(false);
    expect(isServerUrl("https://user@api.example/rim/api", prefixed)).toBe(false);
  });
});

describe("serverFetch on the web", () => {
  it("is a plain fetch with the cookies", async () => {
    desktop.value = false;
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await serverFetch("https://relay.example/api/ws", { cache: "no-store" });
    expect(fetchMock).toHaveBeenCalledWith("https://relay.example/api/ws", {
      cache: "no-store",
      credentials: "include",
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("serverFetch on the desktop", () => {
  it("opens the base once, before the first request goes out", async () => {
    let opened: () => void = () => undefined;
    invoke.mockImplementation((command: string) => {
      if (command === "home_open") return new Promise<null>((r) => (opened = () => r(null)));
      return Promise.resolve(homeAnswer(200));
    });
    const first = serverFetch("https://relay.example/api");
    const second = serverFetch("https://relay.example/api/files/avatar");
    await Promise.resolve();
    expect(callsOf("home_open")).toEqual([["home_open", { apiBase: "https://relay.example" }]]);
    expect(callsOf("home_fetch")).toHaveLength(0);
    opened();
    await Promise.all([first, second]);
    expect(callsOf("home_fetch")).toHaveLength(2);
    expect(invoke.mock.calls[0][0]).toBe("home_open");
  });

  it("opens the new base when the app's server moves", async () => {
    answering();
    await serverFetch("https://relay.example/api");
    base.value = "https://other.example/rim";
    await serverFetch("https://other.example/rim/api");
    expect(callsOf("home_open").map((call) => call[1])).toEqual([
      { apiBase: "https://relay.example" },
      { apiBase: "https://other.example/rim" },
    ]);
  });

  it("opens again after a failed open", async () => {
    invoke.mockRejectedValueOnce({ kind: "INVALID", message: "no" });
    answering();
    await expect(serverFetch("https://relay.example/api")).rejects.toThrow(TypeError);
    await serverFetch("https://relay.example/api");
    expect(callsOf("home_open")).toHaveLength(2);
  });

  it("hands over the URL, method, headers and a string body as bytes", async () => {
    answering();
    await serverFetch("https://relay.example/api", {
      method: "post",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": "c1" },
      body: '{"query":"{ me { id } }"}',
    });
    const [, body, options] = callsOf("home_fetch")[0];
    expect(new TextDecoder().decode(body as Uint8Array)).toBe('{"query":"{ me { id } }"}');
    const args = homeArgs(options);
    expect(args.url).toBe("https://relay.example/api");
    expect(args.method).toBe("POST");
    expect(new Map(args.headers)).toEqual(
      new Map([
        ["content-type", "application/json"],
        ["x-csrf-token", "c1"],
      ]),
    );
  });

  it("sends a FormData body with its multipart boundary", async () => {
    answering();
    const form = new FormData();
    form.append("file", new Blob(["hello"], { type: "text/plain" }), "hello.txt");
    form.append("upload_token", "t1");
    await serverFetch("https://relay.example/api/files/upload", { method: "POST", body: form });
    const [, body, options] = callsOf("home_fetch")[0];
    const type = new Map(homeArgs(options).headers).get("content-type") ?? "";
    expect(type).toMatch(/^multipart\/form-data; boundary=/);
    const text = new TextDecoder().decode(body as Uint8Array);
    expect(text).toContain('filename="hello.txt"');
    expect(text).toContain("hello");
    expect(text).toContain("t1");
  });

  it("sends a Blob body with its type and leaves a GET without a body", async () => {
    answering();
    await serverFetch("https://relay.example/api/plugin-bundles/s1", {
      method: "POST",
      body: new Blob([new Uint8Array([1, 2, 3])], { type: "application/zip" }),
    });
    await serverFetch("https://relay.example/api/attachments/a1/download");
    const [post, get] = callsOf("home_fetch");
    expect([...(post[1] as Uint8Array)]).toEqual([1, 2, 3]);
    expect(new Map(homeArgs(post[2]).headers).get("content-type")).toBe("application/zip");
    expect((get[1] as Uint8Array).length).toBe(0);
    expect(homeArgs(get[2]).method).toBe("GET");
  });

  it("rebuilds the answer as a Response", async () => {
    answering(
      homeAnswer(
        429,
        [
          ["content-type", "application/json"],
          ["retry-after", "7"],
        ],
        '{"error":"rate_limited"}',
      ),
    );
    const res = await serverFetch("https://relay.example/api");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("7");
    expect(await res.json()).toEqual({ error: "rate_limited" });

    answering(homeAnswer(204));
    const empty = await serverFetch("https://relay.example/api");
    expect(empty.status).toBe(204);
    expect(empty.body).toBeNull();
  });

  it("refuses a URL outside the server's API without calling the Tauri side", async () => {
    answering();
    for (const url of [
      "https://evil.example/api",
      "https://relay.example/admin",
      "https://github.com/x/y/releases/download/v1/plugin.zip",
    ]) {
      await expect(serverFetch(url)).rejects.toThrow(TypeError);
    }
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports a refusal or an unreachable server as a network error", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "home_fetch") throw { kind: "UNREACHABLE", message: "connection refused" };
      return null;
    });
    await expect(serverFetch("https://relay.example/api")).rejects.toThrow(
      new TypeError("connection refused"),
    );
  });

  it("rejects at once when the request is aborted", async () => {
    invoke.mockImplementation((command: string) =>
      command === "home_fetch" ? new Promise(() => undefined) : Promise.resolve(null),
    );
    const controller = new AbortController();
    const pending = serverFetch("https://relay.example/api", { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("clearServerSession", () => {
  it("empties the Tauri side's jar on the desktop and does nothing on the web", async () => {
    invoke.mockResolvedValue(null);
    await clearServerSession();
    expect(invoke).toHaveBeenCalledWith("home_clear");
    invoke.mockReset();
    desktop.value = false;
    await clearServerSession();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("a request after a sign-out", () => {
  it("waits until the Tauri side has emptied its jar", async () => {
    let cleared: () => void = () => undefined;
    invoke.mockImplementation((command: string) => {
      if (command === "home_clear") return new Promise<null>((r) => (cleared = () => r(null)));
      return Promise.resolve(command === "home_fetch" ? homeAnswer(200) : null);
    });
    const clear = clearServerSession();
    const request = serverFetch("https://relay.example/api");
    await Promise.resolve();
    await Promise.resolve();
    expect(callsOf("home_fetch")).toHaveLength(0);
    cleared();
    await Promise.all([clear, request]);
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "home_clear",
      "home_open",
      "home_fetch",
    ]);
  });
});

describe("the server's WebSocket", () => {
  it("is the browser's WebSocket on the web", () => {
    desktop.value = false;
    const WebSocketMock = vi.fn(function (this: { url: string }, url: string) {
      this.url = url;
    });
    vi.stubGlobal("WebSocket", WebSocketMock);
    const socket = new ServerSocket("wss://relay.example/api/ws", "graphql-transport-ws");
    expect(WebSocketMock).toHaveBeenCalledWith(
      "wss://relay.example/api/ws",
      "graphql-transport-ws",
    );
    expect(socket).not.toBeInstanceOf(HomeSocket);
  });

  it("is opened by the Tauri side on the desktop, after the base", async () => {
    invoke.mockImplementation(async (command: string) =>
      command === "home_socket_open" ? 4 : null,
    );
    const socket = new ServerSocket("wss://relay.example/api/ws", "graphql-transport-ws");
    expect(socket).toBeInstanceOf(HomeSocket);
    const onopen = vi.fn();
    (socket as HomeSocket).onopen = onopen;
    await vi.waitFor(() => expect(callsOf("home_socket_open")).toHaveLength(1));
    expect(invoke.mock.calls[0]).toEqual(["home_open", { apiBase: "https://relay.example" }]);
    expect(callsOf("home_socket_open")[0][1]).toMatchObject({
      url: "wss://relay.example/api/ws",
      protocol: "graphql-transport-ws",
    });
    channels[0].onmessage({ kind: "open", protocol: "graphql-transport-ws" });
    await vi.waitFor(() => expect(onopen).toHaveBeenCalled());
    (socket as HomeSocket).send("ping");
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("home_socket_send", { socketId: 4, data: "ping" }),
    );
    (socket as HomeSocket).close(1000, "done");
    expect(invoke).toHaveBeenCalledWith("home_socket_close", {
      socketId: 4,
      code: 1000,
      reason: "done",
    });
  });
});
