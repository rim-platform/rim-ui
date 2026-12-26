import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useAuthStore } from "../../auth/state/useAuthStore";
import { useAppDialogStore } from "./useAppDialogStore";

describe("useAppDialogStore", () => {
  beforeEach(() => {
    useAuthStore.getState().setSession({ userId: "alice" });
    useAppDialogStore.getState().open("signOut");
  });

  afterEach(() => {
    useAuthStore.getState().clearSession();
    useAppDialogStore.getState().close();
  });

  it("closes the open dialog when the person signs out", () => {
    useAuthStore.getState().clearSession();
    expect(useAppDialogStore.getState().dialog).toBeNull();
  });

  it("closes the open dialog when the server ends the session", () => {
    useAuthStore.getState().endSession();
    expect(useAppDialogStore.getState().dialog).toBeNull();
  });

  it("closes the open dialog when another account signs in", () => {
    useAuthStore.getState().setSession({ userId: "bob" });
    expect(useAppDialogStore.getState().dialog).toBeNull();
  });

  it("keeps the dialog while the same account stays signed in", () => {
    useAuthStore.getState().setSession({ userId: "alice" });
    useAuthStore.getState().setCsrfToken("token");
    expect(useAppDialogStore.getState().dialog).toBe("signOut");
  });
});
