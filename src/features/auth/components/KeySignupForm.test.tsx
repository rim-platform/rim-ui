import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { ClientError } from "graphql-request";

import { queryKeys } from "../../../core/query/keys";
import { fakeServerInfo, type FakeServerDetails } from "../../../test/serverInfo";
import { createTestQueryClient } from "../../../test/utils";

const api = vi.hoisted(() => ({
  defaultDeviceName: vi.fn(),
  beginEnrollment: vi.fn(),
  signupWithKey: vi.fn(),
  discardKeySignup: vi.fn(),
  abandonKeySignup: vi.fn(),
  deviceKeepsRecoveryKit: vi.fn(),
  requestKeyStorage: vi.fn(),
  confirmRecoveryKitSaved: vi.fn(),
}));

const e2ee = vi.hoisted(() => ({ newAccountSession: vi.fn(), refreshKeyPackages: vi.fn() }));

vi.mock("../../e2ee/runtime/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../e2ee/runtime/session")>()),
  newAccountSession: e2ee.newAccountSession,
}));
vi.mock("../../e2ee/runtime/groups", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../e2ee/runtime/groups")>()),
  refreshKeyPackages: e2ee.refreshKeyPackages,
}));
vi.mock("../../key-identity/api/keyIdentity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../key-identity/api/keyIdentity")>()),
  ...api,
}));
vi.mock("../../../core/graphql/config", () => ({
  getGraphqlEndpoint: () => "http://localhost:8080/api",
}));
vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({ platform: "web" }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(() => Promise.resolve()) }));

import {
  KeyChallengeFailed,
  RegistrationClosed,
  RegistrationUnreadable,
  type KeySignupOptions,
} from "../../key-identity/api/keyIdentity";
import { PowCancelled } from "../../relay/pow/proofOfWork";
import { TERMS_REFUSED_MESSAGE } from "../api/useSignupTerms";
import { MINIMUM_AGE_REFUSED_MESSAGE } from "../api/useMinimumAge";
import { REGISTRATION_FULL_MESSAGE } from "../api/registrationFull";
import { KeySignupForm, type KeySignupTokens } from "./KeySignupForm";

const PHRASE = "abandon amount liar amount expire adjust cage candy arch gather drum buyer".split(
  " ",
);
const draft = {
  draftId: "draft-1",
  principalId: "rimp1_ada",
  inceptionPayload: "{}",
  recoveryKit: `RIM recovery kit (v2)\nAccount id: rimp1_ada\nRecovery phrase: ${PHRASE.join(" ")}\n`,
  recoveryPhrase: PHRASE,
};

function serverError(code: string, message = code, extensions: Record<string, unknown> = {}) {
  return new ClientError(
    {
      status: 200,
      headers: new Headers(),
      errors: [{ message, extensions: { code, ...extensions } }],
    },
    { query: "" },
  );
}

function renderForm(
  tokens: KeySignupTokens = { instanceInviteToken: "inst-tok" },
  workspaceId?: string,
  details: FakeServerDetails = {},
) {
  const qc = createTestQueryClient();
  qc.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, details));
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const onSuccess = vi.fn();
  const onBusyChange = vi.fn();
  const view = render(
    <QueryClientProvider client={qc}>
      <KeySignupForm
        tokens={tokens}
        workspaceId={workspaceId}
        onSuccess={onSuccess}
        onBusyChange={onBusyChange}
      />
    </QueryClientProvider>,
  );
  return { ...view, onSuccess, onBusyChange, invalidate };
}

/** jsdom has no Clipboard API; stub it so the copy button is testable. */
function stubClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  });
}

/** The password every signup here chooses: a passphrase, unticked "Keep me signed in". */
const PASSWORD = "correct horse battery";
const ENTRY = { password: PASSWORD, keep: false };

/** Choose the passphrase, typed twice. */
function typePassword() {
  fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: PASSWORD } });
  fireEvent.change(screen.getByLabelText("Passphrase again"), { target: { value: PASSWORD } });
}

/** Fill in the name and the password, create the keys and tick "I saved it". */
async function reachKit(user: ReturnType<typeof userEvent.setup>, username = "ada") {
  await waitFor(() => expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"));
  await user.type(screen.getByLabelText(/^username/i), username);
  typePassword();
  await user.click(screen.getByRole("button", { name: /create keys/i }));
  await screen.findByLabelText("Recovery phrase");
  await user.click(screen.getByRole("checkbox", { name: /saved my recovery kit/i }));
}

describe("KeySignupForm", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    Object.values(e2ee).forEach((fn) => fn.mockReset());
    e2ee.newAccountSession.mockResolvedValue(null);
    e2ee.refreshKeyPackages.mockResolvedValue(undefined);
    api.defaultDeviceName.mockResolvedValue("Laptop");
    api.beginEnrollment.mockResolvedValue(draft);
    api.abandonKeySignup.mockResolvedValue(undefined);
    api.discardKeySignup.mockResolvedValue(null);
    // A backend that keeps no kit, unless a test says otherwise: the kit is saved first.
    api.deviceKeepsRecoveryKit.mockReturnValue(false);
    api.requestKeyStorage.mockResolvedValue("persisted");
    api.confirmRecoveryKitSaved.mockResolvedValue(undefined);
  });

  it("asks for a username, an optional display name, this device's name and a password, with no email", async () => {
    renderForm();

    expect(screen.getByLabelText(/^username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/display name \(optional\)/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    expect(screen.getByRole("button", { name: "Use a PIN instead" })).toBeInTheDocument();
    expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText(/your recovery kit resets it/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /keep me signed in/i })).not.toBeChecked();
    expect(screen.queryByLabelText(/email/i)).toBeNull();
    // A username is needed before any key is made.
    expect(screen.getByRole("button", { name: /create keys/i })).toBeDisabled();
  });

  it("keeps the display name and device name under More options, closed at first", async () => {
    const user = userEvent.setup();
    renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );

    const details = screen.getByText("More options").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details).toContainElement(screen.getByLabelText(/display name \(optional\)/i));
    expect(details).toContainElement(screen.getByLabelText(/name of this device/i));
    expect(details).not.toContainElement(screen.getByLabelText(/^username/i));

    await user.click(screen.getByText("More options"));
    expect(details.open).toBe(true);
  });

  it("opens More options when the device name is empty", async () => {
    const user = userEvent.setup();
    renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.clear(screen.getByLabelText(/name of this device/i));
    const details = screen.getByText("More options").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(true);
  });

  it("switches between a passphrase and a PIN", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "Use a PIN instead" }));
    expect(screen.getByLabelText("PIN")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use a passphrase instead" }));
    expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
  });

  it("shows the recovery kit and creates the account only once the person saved it", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
    const { onSuccess, onBusyChange, invalidate } = renderForm();

    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.clear(screen.getByLabelText(/name of this device/i));
    await user.type(screen.getByLabelText(/name of this device/i), "Work laptop");
    await user.type(screen.getByLabelText(/^username/i), "ada");
    typePassword();
    await user.click(screen.getByRole("button", { name: /create keys/i }));

    expect(api.beginEnrollment).toHaveBeenCalledWith("Work laptop");
    const grid = await screen.findByLabelText("Recovery phrase");
    expect(within(grid).getAllByRole("listitem")).toHaveLength(12);
    expect(screen.getByText("rimp1_ada")).toBeInTheDocument();
    // The device name is in the keys' certificate now.
    expect(screen.queryByLabelText(/name of this device/i)).toBeNull();

    const create = screen.getByRole("button", { name: /^create account$/i });
    expect(create).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /saved my recovery kit/i }));
    expect(create).toBeEnabled();
    await user.click(create);

    expect(api.signupWithKey).toHaveBeenCalledWith(
      draft,
      { username: "ada", instanceInviteToken: "inst-tok" },
      ENTRY,
      expect.objectContaining({ recoveryKit: "saved" }),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", null));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    // The page keeps the form mounted while a step runs.
    expect(onBusyChange).toHaveBeenCalledWith(true);
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    // The phrase leaves the screen once the account has its keys.
    expect(screen.queryByLabelText("Recovery phrase")).toBeNull();
    expect(api.abandonKeySignup).not.toHaveBeenCalled();
  });

  it("sends a trimmed display name and the page's token, and passes on the server id", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: "srv-1" });
    const { onSuccess } = renderForm({ workspaceInviteToken: "ws-tok" });

    await user.type(screen.getByLabelText(/display name/i), "  Ada L.  ");
    await reachKit(user, "  ada ");
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(api.signupWithKey).toHaveBeenCalledWith(
      draft,
      { username: "ada", displayName: "Ada L.", workspaceInviteToken: "ws-tok" },
      ENTRY,
      expect.anything(),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", "srv-1"));
  });

  it("refuses a display name longer than 64 characters before making keys", async () => {
    const user = userEvent.setup();
    renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.type(screen.getByLabelText(/^username/i), "ada");
    await user.type(screen.getByLabelText(/display name/i), "x".repeat(65));
    await user.click(screen.getByRole("button", { name: /create keys/i }));

    expect(screen.getByText(/at most 64 characters/i)).toBeInTheDocument();
    expect(api.beginEnrollment).not.toHaveBeenCalled();
  });

  it.each([
    ["al ice!", "Use only letters (a–z), digits, _ and -."],
    ["Ab", "Use 3 to 32 characters."],
    ["r_alice", "Usernames starting with r_ are kept for people from other servers."],
    ["Deleted-x", "Usernames starting with deleted- are kept for deleted accounts."],
  ])("refuses the username %s before making any keys", async (username, problem) => {
    const user = userEvent.setup();
    renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.type(screen.getByLabelText(/^username/i), username);
    await user.click(screen.getByRole("button", { name: /create keys/i }));

    expect(screen.getByText(problem)).toBeInTheDocument();
    expect(api.beginEnrollment).not.toHaveBeenCalled();
    expect(api.signupWithKey).not.toHaveBeenCalled();
  });

  it("shows the lowercase username it will save", async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.getByText("3 to 32 characters: letters, digits, _ and -.")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^username/i), "Alice");
    expect(screen.getByText("Saved as alice.")).toBeInTheDocument();
  });

  it("puts the server's username refusal on the field as a sentence", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(
      serverError("VALIDATION", "username must be between 3 and 32 characters"),
    );
    renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(
      await screen.findByText("Username must be between 3 and 32 characters."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says a reserved name in a plain sentence", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(serverError("VALIDATION", "this name is reserved"));
    renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This name is reserved on this server. Choose another username or display name.",
    );
  });

  it("shows a taken username under the field and retries with the same keys", async () => {
    const user = userEvent.setup();
    api.signupWithKey
      .mockRejectedValueOnce(serverError("CONFLICT", "username already exists"))
      .mockResolvedValueOnce({ userId: "u-ada", serverId: null });
    const { onSuccess } = renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(await screen.findByText(/^This username is taken\./)).toBeInTheDocument();
    // The kit stays on screen: the keys are the same for the next try.
    expect(screen.getByLabelText("Recovery phrase")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^username/i), "2");
    expect(screen.queryByText(/^This username is taken\./)).toBeNull();
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(api.beginEnrollment).toHaveBeenCalledTimes(1);
    expect(api.signupWithKey).toHaveBeenLastCalledWith(
      draft,
      { username: "ada2", instanceInviteToken: "inst-tok" },
      ENTRY,
      expect.anything(),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", null));
  });

  it("shows the proof-of-work with its time, says why it is slow, and can cancel it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
      api.signupWithKey.mockImplementationOnce(
        (_draft: unknown, _fields: unknown, _entry: unknown, options: KeySignupOptions) =>
          new Promise((_resolve, reject) => {
            options.onProofOfWork?.(24);
            options.signal?.addEventListener("abort", () => reject(new PowCancelled()));
          }),
      );
      const { onBusyChange } = renderForm({});

      await reachKit(user);
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent(/checking this is a real device/i);
      expect(status).toHaveTextContent(/an invite takes the place of it/i);
      expect(within(status).getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
      expect(status).not.toHaveTextContent(/million/);
      act(() => {
        vi.advanceTimersByTime(11_000);
      });
      expect(status).toHaveTextContent(/1[12] s/);
      expect(status).toHaveTextContent(/16\.8 million hashes/);
      expect(status).toHaveTextContent(/seconds in the desktop app.*tens of seconds in a browser/);
      expect(onBusyChange).toHaveBeenLastCalledWith(true);

      await user.click(within(status).getByRole("button", { name: /cancel/i }));

      await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByLabelText("Recovery phrase")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^create account$/i })).toBeEnabled();
      expect(onBusyChange).toHaveBeenLastCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the server's words when it refuses the proof-of-work and offers to try again", async () => {
    const user = userEvent.setup();
    api.signupWithKey
      .mockRejectedValueOnce(
        serverError("VALIDATION", "proofOfWork does not have the required leading zero bits"),
      )
      .mockResolvedValueOnce({ userId: "u-ada", serverId: null });
    const { onSuccess } = renderForm({});

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("proofOfWork does not have the required leading zero bits");
    await user.click(within(alert).getByRole("button", { name: /try again/i }));

    expect(api.signupWithKey).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", null));
  });

  it("says when the server's registration could not be read and offers to try again", async () => {
    const user = userEvent.setup();
    api.signupWithKey
      .mockRejectedValueOnce(new RegistrationUnreadable(new Error("offline")))
      .mockResolvedValueOnce({ userId: "u-ada", serverId: null });
    const { onSuccess } = renderForm({});

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/could not read how this server takes new accounts/i);
    expect(alert).toHaveTextContent(/the account was not created/i);
    await user.click(within(alert).getByRole("button", { name: /try again/i }));

    expect(api.signupWithKey).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", null));
  });

  it("shows the server's message when an email-bound invite refuses the address", async () => {
    const user = userEvent.setup();
    const refusal = "this invite admits only the email address it was issued for";
    api.signupWithKey.mockRejectedValueOnce(serverError("VALIDATION", refusal));
    renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(
      await screen.findByText("This invite admits only the email address it was issued for."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/"response"/)).toBeNull();
  });

  it("offers no retry button for a refusal that is not about the proof-of-work", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(
      serverError("FORBIDDEN", "this key identity is blocked on this server"),
    );
    renderForm({});

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("this key identity is blocked on this server");
    expect(within(alert).queryByRole("button")).toBeNull();
  });

  it.each([
    [
      "a key identity already in use",
      serverError("CONFLICT", "another account on this server already uses this key identity"),
      /already uses these keys/i,
    ],
    [
      "a validation error, in the server's words",
      serverError("VALIDATION", "display name must be at most 64 characters"),
      /Display name must be at most 64 characters\./,
    ],
    [
      "an email-bound invite refusing a key-only signup, in the server's words",
      serverError("VALIDATION", "this invite admits only the email address it was issued for"),
      /This invite admits only the email address it was issued for\./,
    ],
    [
      "a rate limit, with the wait",
      serverError("RATE_LIMITED", "rate limit exceeded", { retryAfterSeconds: 300 }),
      /too many sign-ups.*try again in 5 minutes/i,
    ],
    [
      "a rate limit on the challenge, as attempts rather than sign-ups",
      new KeyChallengeFailed(serverError("RATE_LIMITED")),
      /too many attempts.*wait a minute/i,
    ],
    ["an invalid token", serverError("INVALID_TOKEN"), /invite link is no longer valid/i],
    ["an expired token", serverError("EXPIRED_TOKEN"), /invite link has expired/i],
    [
      "a refused signature",
      serverError("UNAUTHENTICATED"),
      /did not accept this computer's signature/i,
    ],
    ["any other failure", new Error("Network down"), /network down/i],
  ])("explains %s and keeps the draft", async (_case, error, text) => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(error);
    const { onSuccess } = renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText("Recovery phrase")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^create account$/i })).toBeEnabled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(api.abandonKeySignup).not.toHaveBeenCalled();
  });

  it("discards the keys and starts over", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(serverError("EXPIRED_TOKEN"));
    renderForm();

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: /start over/i }));

    expect(api.discardKeySignup).toHaveBeenCalledWith(draft, ENTRY);
    expect(screen.queryByLabelText("Recovery phrase")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByRole("button", { name: /create keys/i })).toBeInTheDocument();
  });

  it("gives up on the keys when the page closes before the account is created", async () => {
    const user = userEvent.setup();
    const { unmount } = renderForm();

    await reachKit(user);
    unmount();

    expect(api.abandonKeySignup).toHaveBeenCalledWith(draft);
  });

  it("explains a failure to create the keys", async () => {
    const user = userEvent.setup();
    api.beginEnrollment.mockRejectedValueOnce(new Error("key storage: locked"));
    renderForm();

    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.type(screen.getByLabelText(/^username/i), "ada");
    await user.click(screen.getByRole("button", { name: /create keys/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/key storage: locked/);
    expect(screen.queryByLabelText("Recovery phrase")).toBeNull();
  });

  it("opens the account when discarding finds that a failed attempt created it", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockRejectedValueOnce(new Error("Network down"));
    api.discardKeySignup.mockResolvedValueOnce({ userId: "u-ada", serverId: null });
    const { onSuccess } = renderForm({ workspaceInviteToken: "ws-tok" }, "srv-preview");

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: /start over/i }));

    // The answer naming the workspace was lost; the invite's preview names it.
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", "srv-preview"));
  });

  it("lands in the previewed workspace when the account was found after a lost answer", async () => {
    const user = userEvent.setup();
    api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
    const { onSuccess } = renderForm({ workspaceInviteToken: "ws-tok" }, "srv-preview");

    await reachKit(user);
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("u-ada", "srv-preview"));
  });

  it("says when the kit could not be copied", async () => {
    const user = userEvent.setup();
    renderForm();
    await reachKit(user);

    // userEvent installs its own clipboard; stub after it, and click without it.
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    fireEvent.click(screen.getByRole("button", { name: /copy kit/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not copy/i);
  });

  describe("where this device keeps the recovery kit", () => {
    beforeEach(() => {
      api.deviceKeepsRecoveryKit.mockReturnValue(true);
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
    });

    /** Fill in the name and create the account, which makes the keys first. */
    async function createAccount(user: ReturnType<typeof userEvent.setup>) {
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();
      expect(screen.queryByRole("button", { name: /create keys/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: /^create account$/i }));
    }

    it("creates the account first, then shows the kit, and opens the account once it is saved", async () => {
      const user = userEvent.setup();
      const { onSuccess, onBusyChange } = renderForm();

      await createAccount(user);

      expect(api.signupWithKey).toHaveBeenCalledWith(
        draft,
        { username: "ada", instanceInviteToken: "inst-tok" },
        ENTRY,
        expect.objectContaining({ recoveryKit: "later" }),
      );
      expect(await screen.findByText("Your account is ready.")).toBeInTheDocument();
      expect(
        within(screen.getByLabelText("Recovery phrase")).getAllByRole("listitem"),
      ).toHaveLength(12);
      expect(screen.getByText(/second device also keeps you signed in/i)).toBeInTheDocument();
      // The page keeps the form while the kit is on screen.
      expect(onBusyChange).toHaveBeenLastCalledWith(true);
      expect(onSuccess).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "I saved it" }));
      expect(api.confirmRecoveryKitSaved).toHaveBeenCalledWith("rimp1_ada");
      expect(await screen.findByText("Recovery kit saved")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Done" }));

      expect(onSuccess).toHaveBeenCalledWith("u-ada", null);
      expect(onBusyChange).toHaveBeenLastCalledWith(false);
      expect(api.abandonKeySignup).not.toHaveBeenCalled();
    });

    it("checks the password before the account is created, and sends the keep choice", async () => {
      const user = userEvent.setup();
      renderForm();
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
      await user.type(screen.getByLabelText(/^username/i), "ada");
      await user.click(screen.getByRole("button", { name: "Use a PIN instead" }));
      const create = screen.getByRole("button", { name: /^create account$/i });

      fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "12345" } });
      fireEvent.change(screen.getByLabelText("PIN again"), { target: { value: "12345" } });
      await user.click(create);
      expect(screen.getByText("A PIN has at least 6 digits.")).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "123456" } });
      fireEvent.change(screen.getByLabelText("PIN again"), { target: { value: "123465" } });
      await user.click(create);
      expect(screen.getByText("The two entries do not match.")).toBeInTheDocument();
      expect(api.beginEnrollment).not.toHaveBeenCalled();
      expect(api.signupWithKey).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText("PIN again"), { target: { value: "123456" } });
      await user.click(screen.getByRole("checkbox", { name: /keep me signed in/i }));
      await user.click(create);

      expect(api.signupWithKey).toHaveBeenCalledWith(
        draft,
        { username: "ada", instanceInviteToken: "inst-tok" },
        { password: "123456", keep: true },
        expect.objectContaining({ recoveryKit: "later" }),
      );
    });

    const newSession = { userId: "u-ada" };

    it("sets up encryption keys while the recovery kit is still on screen", async () => {
      const user = userEvent.setup();
      e2ee.newAccountSession.mockResolvedValue(newSession);
      const { onSuccess } = renderForm();

      await createAccount(user);

      await waitFor(() => expect(e2ee.refreshKeyPackages).toHaveBeenCalledWith(newSession));
      expect(e2ee.newAccountSession).toHaveBeenCalledWith("u-ada");
      expect(await screen.findByText("Your account is ready.")).toBeInTheDocument();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("leaves the kit screen working when setting up the keys fails", async () => {
      const user = userEvent.setup();
      e2ee.newAccountSession.mockResolvedValue(newSession);
      e2ee.refreshKeyPackages.mockRejectedValue(new Error("offline"));
      const { onSuccess } = renderForm();

      await createAccount(user);
      await waitFor(() => expect(e2ee.refreshKeyPackages).toHaveBeenCalled());
      expect(screen.queryByRole("alert")).toBeNull();
      await user.click(await screen.findByRole("button", { name: "Later" }));

      expect(onSuccess).toHaveBeenCalledWith("u-ada", null);
    });

    it("opens the account on Later without confirming the kit", async () => {
      const user = userEvent.setup();
      const { onSuccess } = renderForm();

      await createAccount(user);
      await user.click(await screen.findByRole("button", { name: "Later" }));

      expect(onSuccess).toHaveBeenCalledWith("u-ada", null);
      expect(api.confirmRecoveryKitSaved).not.toHaveBeenCalled();
    });

    it("keeps the device name and offers no Start over after a refusal when the kit comes after", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockRejectedValueOnce(serverError("EXPIRED_TOKEN"));
      renderForm();

      await createAccount(user);

      await screen.findByRole("alert");
      expect(screen.getByLabelText(/name of this device/i)).toBeDisabled();
      expect(screen.queryByRole("button", { name: /start over|discard keys/i })).toBeNull();
      expect(screen.queryByText(/start over makes new keys/i)).toBeNull();
    });

    it("keeps the keys after a refusal and retries with them, showing no kit yet", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockRejectedValueOnce(serverError("CONFLICT", "username taken"));
      renderForm();

      await createAccount(user);

      expect(await screen.findByText(/username is taken/i)).toBeInTheDocument();
      expect(screen.queryByLabelText("Recovery phrase")).toBeNull();
      await user.type(screen.getByLabelText(/^username/i), "2");
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.beginEnrollment).toHaveBeenCalledTimes(1);
      expect(api.signupWithKey).toHaveBeenLastCalledWith(
        draft,
        expect.objectContaining({ username: "ada2" }),
        ENTRY,
        expect.objectContaining({ recoveryKit: "later" }),
      );
      expect(await screen.findByText("Your account is ready.")).toBeInTheDocument();
    });
  });

  it("warns when the browser refuses to keep its data, and makes keys only once accepted", async () => {
    const user = userEvent.setup();
    api.requestKeyStorage.mockResolvedValue("refused");
    renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
    );
    await user.type(screen.getByLabelText(/^username/i), "ada");

    await user.click(screen.getByRole("button", { name: /create keys/i }));
    const prompt = await screen.findByRole("alertdialog");
    expect(prompt).toHaveTextContent(/may clear it/i);
    expect(prompt).toHaveFocus();
    expect(prompt).toHaveTextContent(/you.ll save a recovery kit on the next screen/i);
    expect(api.beginEnrollment).not.toHaveBeenCalled();

    await user.click(within(prompt).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.beginEnrollment).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /create keys/i }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByLabelText("Recovery phrase")).toBeInTheDocument();
    expect(api.beginEnrollment).toHaveBeenCalledTimes(1);
  });

  it.each(["persisted", "unavailable"])(
    "makes keys without asking when the browser answers %s",
    async (answer) => {
      const user = userEvent.setup();
      api.requestKeyStorage.mockResolvedValue(answer);
      renderForm();

      await reachKit(user);

      expect(api.requestKeyStorage).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    },
  );

  describe("terms of service", () => {
    const TERMS = "https://acme.example/terms";
    const termsBox = () => screen.getByRole("checkbox", { name: "I accept the terms of use" });
    const kitBox = () => screen.getByRole("checkbox", { name: /saved my recovery kit/i });

    it("keeps Create keys disabled until the terms are accepted, then sends their URL", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
      renderForm(undefined, undefined, { termsUrl: TERMS });
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();

      expect(screen.getByRole("link", { name: TERMS })).toHaveAttribute("href", TERMS);
      expect(screen.getByRole("button", { name: /create keys/i })).toBeDisabled();
      await user.click(termsBox());
      await user.click(screen.getByRole("button", { name: /create keys/i }));
      await screen.findByLabelText("Recovery phrase");
      await user.click(kitBox());
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.signupWithKey).toHaveBeenCalledWith(
        draft,
        { username: "ada", instanceInviteToken: "inst-tok", acceptedTermsUrl: TERMS },
        ENTRY,
        expect.anything(),
      );
    });

    it("shows a refusal over the terms at the checkbox, unticks it and keeps the keys", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockRejectedValue(
        serverError(
          "VALIDATION",
          "the terms of service must be accepted: send the server's terms URL as the accepted terms",
        ),
      );
      renderForm(undefined, undefined, { termsUrl: TERMS });
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();
      await user.click(termsBox());
      await user.click(screen.getByRole("button", { name: /create keys/i }));
      await screen.findByLabelText("Recovery phrase");
      await user.click(kitBox());
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(await screen.findByText(TERMS_REFUSED_MESSAGE)).toBeInTheDocument();
      expect(termsBox()).not.toBeChecked();
      expect(screen.getByRole("button", { name: /^create account$/i })).toBeDisabled();
      expect(screen.getByLabelText("Recovery phrase")).toBeInTheDocument();
    });

    it("links the terms, opening them in a new tab on the web", () => {
      renderForm(undefined, undefined, { termsUrl: TERMS });
      const link = screen.getByRole("link", { name: TERMS });
      expect(link).toHaveAttribute("href", TERMS);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });

    it("opens the terms in the system browser on the desktop", async () => {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
      try {
        const user = userEvent.setup();
        renderForm(undefined, undefined, { termsUrl: TERMS });
        await user.click(screen.getByRole("link", { name: TERMS }));
        await waitFor(() => expect(openUrl).toHaveBeenCalledWith(TERMS));
      } finally {
        delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      }
    });

    it("asks nothing and sends no terms on a server without them", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
      renderForm(undefined, undefined, { termsUrl: null });

      await reachKit(user);
      // No terms to accept.
      expect(screen.queryByRole("checkbox", { name: /terms/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.signupWithKey.mock.calls[0][1]).not.toHaveProperty("acceptedTermsUrl");
    });
  });

  describe("minimum age and a full server", () => {
    const ageBox = () => screen.getByRole("checkbox", { name: "I am at least 16" });
    const kitBox = () => screen.getByRole("checkbox", { name: /saved my recovery kit/i });

    async function reachCreate(user: ReturnType<typeof userEvent.setup>) {
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();
    }

    it("keeps Create keys disabled until the age is confirmed, then sends it", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
      renderForm(undefined, undefined, { minimumAge: 16 });
      await reachCreate(user);

      expect(screen.getByRole("button", { name: /create keys/i })).toBeDisabled();
      await user.click(ageBox());
      await user.click(screen.getByRole("button", { name: /create keys/i }));
      await screen.findByLabelText("Recovery phrase");
      await user.click(kitBox());
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.signupWithKey).toHaveBeenCalledWith(
        draft,
        { username: "ada", instanceInviteToken: "inst-tok", confirmedMinimumAge: 16 },
        ENTRY,
        expect.anything(),
      );
    });

    it("asks for the minimum age beside the terms, then sends both back", async () => {
      const terms = "https://acme.example/api/terms?v=Zx9-a_b";
      const user = userEvent.setup();
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
      renderForm(undefined, undefined, { termsUrl: terms, minimumAge: 16 });
      await reachCreate(user);
      // Terms the server serves itself are linked with their version, and sent back unchanged.
      expect(screen.getByRole("link", { name: terms })).toHaveAttribute("href", terms);
      await user.click(screen.getByRole("checkbox", { name: "I accept the terms of use" }));

      expect(screen.getByRole("button", { name: /create keys/i })).toBeDisabled();
      await user.click(ageBox());
      await user.click(screen.getByRole("button", { name: /create keys/i }));
      await screen.findByLabelText("Recovery phrase");
      await user.click(kitBox());
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.signupWithKey.mock.calls[0][1]).toMatchObject({
        acceptedTermsUrl: terms,
        confirmedMinimumAge: 16,
      });
    });

    it("asks for no age and sends none on a server without one", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockResolvedValue({ userId: "u-ada", serverId: null });
      renderForm(undefined, undefined, { minimumAge: null });

      await reachKit(user);
      expect(screen.queryByRole("checkbox", { name: /i am at least/i })).toBeNull();
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(api.signupWithKey.mock.calls[0][1]).not.toHaveProperty("confirmedMinimumAge");
    });

    it("shows a refusal over the age at the checkbox, unticks it and rereads the server", async () => {
      const user = userEvent.setup();
      api.signupWithKey.mockRejectedValue(
        serverError(
          "VALIDATION",
          "the minimum age must be confirmed: send the server's minimum age as the confirmed minimum age once the person confirms reaching it",
        ),
      );
      const { invalidate } = renderForm(undefined, undefined, { minimumAge: 16 });
      await reachCreate(user);
      await user.click(ageBox());
      await user.click(screen.getByRole("button", { name: /create keys/i }));
      await screen.findByLabelText("Recovery phrase");
      await user.click(kitBox());
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(await screen.findByText(MINIMUM_AGE_REFUSED_MESSAGE)).toBeInTheDocument();
      expect(ageBox()).not.toBeChecked();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.serverInfo });
      expect(screen.getByLabelText("Recovery phrase")).toBeInTheDocument();
    });

    it.each([
      ["the server's refusal", () => serverError("REGISTRATION_FULL", "this server is full")],
      ["the discovery document", () => new RegistrationClosed()],
    ])("says the server is full when %s says so", async (_what, error) => {
      const user = userEvent.setup();
      api.signupWithKey.mockRejectedValueOnce(error());
      renderForm();
      await reachKit(user);
      await user.click(screen.getByRole("button", { name: /^create account$/i }));

      expect(await screen.findByText(REGISTRATION_FULL_MESSAGE)).toBeInTheDocument();
    });
  });
  describe("what is still missing", () => {
    const TERMS = "https://acme.example/terms";
    const button = () => screen.getByRole("button", { name: /create (keys|account)/i });
    const line = (text: string) => screen.getByText(text);

    function renderReasons(
      props: { ready?: boolean; notReadyReason?: string } = {},
      details: FakeServerDetails = {},
    ) {
      const qc = createTestQueryClient();
      qc.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, details));
      return render(
        <QueryClientProvider client={qc}>
          <KeySignupForm tokens={{}} onSuccess={vi.fn()} {...props} />
        </QueryClientProvider>,
      );
    }

    async function nameDevice() {
      await waitFor(() =>
        expect(screen.getByLabelText(/name of this device/i)).toHaveValue("Laptop"),
      );
    }

    it("names the page's own reason first and ties it to the button", async () => {
      renderReasons({ ready: false, notReadyReason: "Enter your invite code to continue." });
      await nameDevice();

      expect(button()).toBeDisabled();
      expect(button()).toHaveAccessibleDescription("Enter your invite code to continue.");
    });

    it("asks for a username, a device name and a password in turn", async () => {
      api.deviceKeepsRecoveryKit.mockReturnValue(true);
      const user = userEvent.setup();
      renderReasons();
      await nameDevice();

      expect(line("Choose a username.")).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^username/i), "ada");

      await user.clear(screen.getByLabelText(/name of this device/i));
      expect(line("Name this device.")).toBeInTheDocument();
      await user.type(screen.getByLabelText(/name of this device/i), "Laptop");

      expect(line("Choose a password.")).toBeInTheDocument();
      expect(button()).toBeDisabled();
      expect(button()).toHaveAccessibleDescription("Choose a password.");
      typePassword();

      expect(button()).toBeEnabled();
      expect(screen.queryByText(/choose a|name this|accept the|confirm your/i)).toBeNull();
      expect(button()).not.toHaveAccessibleDescription();
    });

    it("asks for the terms and the age", async () => {
      const user = userEvent.setup();
      renderReasons({}, { termsUrl: TERMS, minimumAge: 16 });
      await nameDevice();
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();

      expect(line("Accept the terms to continue.")).toBeInTheDocument();
      await user.click(screen.getByRole("checkbox", { name: "I accept the terms of use" }));
      expect(line("Confirm your age to continue.")).toBeInTheDocument();
      await user.click(screen.getByRole("checkbox", { name: /i am at least 16/i }));

      expect(button()).toBeEnabled();
      expect(screen.queryByText(/to continue\./)).toBeNull();
    });

    it("asks for the recovery kit to be saved once the keys exist", async () => {
      const user = userEvent.setup();
      renderReasons();
      await nameDevice();
      await user.type(screen.getByLabelText(/^username/i), "ada");
      typePassword();
      await user.click(button());
      await screen.findByLabelText("Recovery phrase");

      expect(line("Save your recovery kit to continue.")).toBeInTheDocument();
      await user.click(screen.getByRole("checkbox", { name: /saved my recovery kit/i }));
      expect(screen.queryByText("Save your recovery kit to continue.")).toBeNull();
    });
  });
});
