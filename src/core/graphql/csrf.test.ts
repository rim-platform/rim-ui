import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { http, HttpResponse } from "msw";

const desktop = vi.hoisted(() => ({ value: false }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => desktop.value,
  invoke,
}));

import { homeAnswer, homeArgs } from "../../test/homeFetch";
import { server } from "../../test/mocks/server";
import { useAuthStore } from "../../features/auth/state/useAuthStore";
import { createGraphqlClient } from "./client";
import { authHeaders, csrfHeader, csrfToken } from "./csrf";
import { setSessionSecret } from "./sessionSecret";

/** Sets the `rim_csrf` cookie, or removes it for `null`. */
function csrfCookie(value: string | null) {
  document.cookie =
    value === null ? "rim_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT" : `rim_csrf=${value}`;
}

describe("csrfToken", () => {
  beforeEach(() => {
    desktop.value = false;
    useAuthStore.setState({ csrfToken: "from-sign-in" });
    csrfCookie("from-cookie");
  });

  afterEach(() => {
    useAuthStore.setState({ csrfToken: null });
    csrfCookie(null);
  });

  it("reads the cookie in the web app, whatever the sign-in returned", () => {
    expect(csrfToken()).toBe("from-cookie");
  });

  it("sends the token the sign-in returned in the desktop app", () => {
    desktop.value = true;
    expect(csrfToken()).toBe("from-sign-in");
  });

  it("falls back to the cookie in the desktop app while it keeps no token", () => {
    desktop.value = true;
    useAuthStore.setState({ csrfToken: null });
    expect(csrfToken()).toBe("from-cookie");
  });

  it("adds the header only when there is a token", () => {
    expect(csrfHeader()).toEqual({ "x-csrf-token": "from-cookie" });
    csrfCookie(null);
    expect(csrfHeader()).toEqual({});
  });

  it("is what the GraphQL client sends in X-CSRF-Token", async () => {
    let sent: string | null = null;
    server.use(
      http.post("*/api", ({ request }) => {
        sent = request.headers.get("x-csrf-token");
        return HttpResponse.json({ data: { logout: true } });
      }),
    );

    await createGraphqlClient().request("mutation Logout { logout }");

    expect(sent).toBe("from-cookie");
  });

  it("is what the desktop's GraphQL client hands the Tauri side in X-CSRF-Token", async () => {
    desktop.value = true;
    invoke.mockImplementation(async (command: string) =>
      command === "home_fetch"
        ? homeAnswer(200, [["content-type", "application/json"]], '{"data":{"logout":true}}')
        : null,
    );

    await createGraphqlClient().request("mutation Logout { logout }");

    const call = invoke.mock.calls.find(([command]) => command === "home_fetch");
    const headers = new Map(homeArgs(call?.[2]).headers);
    expect(headers.get("x-csrf-token")).toBe("from-sign-in");
  });
});

describe("authHeaders", () => {
  afterEach(() => {
    setSessionSecret(null);
    csrfCookie(null);
  });

  it("carries the CSRF token and the session secret, each when there is one", () => {
    desktop.value = false;
    expect(authHeaders()).toEqual({});
    csrfCookie("token");
    expect(authHeaders()).toEqual({ "x-csrf-token": "token" });
    setSessionSecret("c2VjcmV0");
    expect(authHeaders()).toEqual({ "x-csrf-token": "token", "x-rim-session-secret": "c2VjcmV0" });
  });
});
