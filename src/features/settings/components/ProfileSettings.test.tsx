import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";

import { ServerFeatureState } from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { LIMITS_USER_ID, limitsQueryClient } from "../../../test/limits";
import { server } from "../../../test/mocks/server";
import { serverInfoQueryClient, type FakeFeatures } from "../../../test/serverInfo";
import { probationText } from "../../limits/limits";
import { useAppDialogStore } from "../../commands/state/useAppDialogStore";

const currentUser = vi.hoisted(() => ({
  data: {
    id: "u1",
    username: "alice",
    displayName: "Alice",
    avatarUrl: null,
    statusText: null,
    bio: null,
  },
  isPending: false,
}));

vi.mock("../../workspaces/api/useCurrentUser", () => ({
  useCurrentUser: () => currentUser,
}));

vi.mock("../utils/resizeImage", () => ({
  resizeImageToBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

import { resizeImageToBlob } from "../utils/resizeImage";
import { ProfileSettings } from "./ProfileSettings";
import { formatDateTime } from "../../../shared/utils/formatTime";
import { toast } from "../../../shared/toast";

function renderProfile(client: QueryClient) {
  function Providers({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return render(<ProfileSettings />, { wrapper: Providers });
}

function renderWithFeatures(features: FakeFeatures = {}) {
  return renderProfile(serverInfoQueryClient(features));
}

function filePicker(container: HTMLElement): HTMLInputElement | null {
  return container.querySelector('input[type="file"]');
}

describe("ProfileSettings and the avatars switch", () => {
  it("opens the file picker from the avatar while the server runs profile pictures", () => {
    const { container } = renderWithFeatures();
    const picker = filePicker(container);
    expect(picker).not.toBeNull();
    const click = vi.spyOn(picker!, "click");

    fireEvent.click(screen.getByTitle("Change avatar"));

    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/click to upload avatar/i)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows the initial and a notice, with no upload, while the operator switched them off", () => {
    const { container } = renderWithFeatures({ avatars: ServerFeatureState.DISABLED });

    expect(screen.queryByTitle("Change avatar")).not.toBeInTheDocument();
    expect(filePicker(container)).toBeNull();
    expect(screen.queryByText(/click to upload avatar/i)).not.toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Profile pictures are switched off on this server.",
    );
  });

  it("keeps the upload while the server's features cannot be read", async () => {
    server.use(http.post("*/api", () => HttpResponse.error()));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderProfile(client);

    await waitFor(() => expect(client.getQueryState(queryKeys.serverInfo)?.status).toBe("error"));
    expect(screen.getByTitle("Change avatar")).toBeInTheDocument();
    expect(filePicker(container)).not.toBeNull();
  });
});

const HOUR = 60 * 60_000;

/** A client signed in as `LIMITS_USER_ID`, in probation until `probationEndsAt` and locked until `lockedUntil`. */
function restrictedClient({
  probationEndsAt,
  lockedUntil = null,
}: {
  probationEndsAt?: string;
  lockedUntil?: string | null;
}): QueryClient {
  const client = limitsQueryClient({}, probationEndsAt);
  client.setQueryData(queryKeys.profileLock(LIMITS_USER_ID), lockedUntil);
  return client;
}

describe("ProfileSettings during probation and a lock", () => {
  it("keeps the display name but not the picture, status or bio during probation", () => {
    const endsAt = new Date(Date.now() + HOUR).toISOString();
    const { container } = renderProfile(restrictedClient({ probationEndsAt: endsAt }));

    expect(screen.getByTestId("profile-restriction")).toHaveTextContent(
      probationText("set a profile picture, bio or status", endsAt),
    );
    expect(screen.getByTitle("Change avatar")).toBeDisabled();
    expect(filePicker(container)).toBeDisabled();
    expect(screen.getByLabelText("Bio")).toBeDisabled();
    expect(screen.getByLabelText("Display name")).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Alicia" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("says nothing about uploading a picture during probation", () => {
    const endsAt = new Date(Date.now() + HOUR).toISOString();
    renderProfile(restrictedClient({ probationEndsAt: endsAt }));

    expect(screen.queryByText(/Click to upload avatar/)).toBeNull();
  });

  it("saves only the display name during probation", async () => {
    const sent = vi.fn();
    server.use(
      http.post("*/api", async ({ request }) => {
        const body = (await request.json()) as {
          operationName?: string;
          variables?: Record<string, unknown>;
        };
        if (body.operationName !== "UpdateMyProfile") return undefined;
        sent(body.variables);
        return HttpResponse.json({
          data: {
            updateMyProfile: {
              id: "u1",
              username: "alice",
              displayName: "Alicia",
              avatarUrl: null,
              statusText: null,
              bio: null,
            },
          },
        });
      }),
    );
    const endsAt = new Date(Date.now() + HOUR).toISOString();
    renderProfile(restrictedClient({ probationEndsAt: endsAt }));

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Alicia" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent).toHaveBeenCalledWith({ input: { displayName: "Alicia" } });
  });

  it("disables every field, the picture and Save while the operators lock the profile", () => {
    const lockedUntil = new Date(Date.now() + 24 * HOUR).toISOString();
    const { container } = renderProfile(restrictedClient({ lockedUntil }));

    expect(screen.getByTestId("profile-restriction")).toHaveTextContent(
      `This server's operators locked your profile until ${formatDateTime(lockedUntil)}.`,
    );
    expect(screen.getByTitle("Change avatar")).toBeDisabled();
    expect(filePicker(container)).toBeDisabled();
    expect(screen.getByLabelText("Display name")).toBeDisabled();
    expect(screen.getByLabelText("Bio")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows no note and keeps everything editable once a lock has ended", () => {
    const lockedUntil = new Date(Date.now() - HOUR).toISOString();
    renderProfile(restrictedClient({ lockedUntil }));

    expect(screen.queryByTestId("profile-restriction")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Display name")).toBeEnabled();
    expect(screen.getByLabelText("Bio")).toBeEnabled();
    expect(screen.getByTitle("Change avatar")).toBeEnabled();
  });

  it("asks a server too old to lock profiles nothing it refuses twice and keeps the form", async () => {
    let asked = 0;
    server.use(
      http.post("*/api", async ({ request }) => {
        const body = (await request.json()) as { operationName?: string };
        if (body.operationName !== "MeProfileLock") return undefined;
        asked += 1;
        return HttpResponse.json({
          errors: [{ message: 'Unknown field "profileLockedUntil" on type "User".' }],
        });
      }),
    );
    const client = limitsQueryClient();
    renderProfile(client);

    await waitFor(() =>
      expect(client.getQueryState(queryKeys.profileLock(LIMITS_USER_ID))?.status).toBe("success"),
    );
    expect(asked).toBe(1);
    expect(screen.queryByTestId("profile-restriction")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Display name")).toBeEnabled();
  });
});

describe("ProfileSettings picture upload", () => {
  it("accepts a 5 MB photo and uploads it resized", async () => {
    const uploaded = vi.fn();
    server.use(
      http.post("*/api/files/avatar", () => {
        uploaded();
        return HttpResponse.json({ url: "/api/files/avatars/u1/avatar.png" });
      }),
      http.post("*/api", async ({ request }) => {
        const body = (await request.json()) as { operationName?: string };
        if (body.operationName !== "UpdateMyProfile") return undefined;
        return HttpResponse.json({
          data: {
            updateMyProfile: {
              id: "u1",
              username: "alice",
              displayName: "Alice",
              avatarUrl: "/api/files/avatars/u1/avatar.png",
              statusText: null,
              bio: null,
            },
          },
        });
      }),
    );
    const { container } = renderProfile(restrictedClient({}));
    const photo = new File([new Uint8Array(5 * 1024 * 1024)], "photo.jpg", { type: "image/jpeg" });

    fireEvent.change(filePicker(container)!, { target: { files: [photo] } });

    await waitFor(() => expect(uploaded).toHaveBeenCalledTimes(1));
    expect(resizeImageToBlob).toHaveBeenCalledWith(photo, 256);
    expect(screen.queryByText(/must be under/)).not.toBeInTheDocument();
  });

  it("refuses a file over 10 MB before resizing it", () => {
    vi.mocked(resizeImageToBlob).mockClear();
    const { container } = renderProfile(restrictedClient({}));
    const photo = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "huge.jpg", {
      type: "image/jpeg",
    });

    fireEvent.change(filePicker(container)!, { target: { files: [photo] } });

    expect(screen.getByText("Image must be under 10MB.")).toBeInTheDocument();
    expect(resizeImageToBlob).not.toHaveBeenCalled();
  });
});

const PROFILE = {
  id: "u1",
  username: "alice",
  displayName: "Alice",
  avatarUrl: null,
  statusText: null,
  bio: null as string | null,
};

/** Answers UpdateMyProfile with `PROFILE`, calling `sent` with the variables; `gate` delays the reply. */
function answerProfileUpdate(sent: (v: unknown) => void, gate?: Promise<void>) {
  server.use(
    http.post("*/api", async ({ request }) => {
      const body = (await request.json()) as {
        operationName?: string;
        variables?: Record<string, unknown>;
      };
      if (body.operationName !== "UpdateMyProfile") return undefined;
      sent(body.variables);
      if (gate) await gate;
      return HttpResponse.json({ data: { updateMyProfile: PROFILE } });
    }),
  );
}

describe("ProfileSettings as a form", () => {
  it("keeps Save off until something changed", () => {
    renderProfile(restrictedClient({}));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Hi" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("shows Saved after a save and hides it on the next edit", async () => {
    answerProfileUpdate(vi.fn());
    renderProfile(restrictedClient({}));
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Hi there" } });
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("keeps typed text when the profile reloads", () => {
    const client = restrictedClient({});
    const { rerender } = renderProfile(client);
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Typing" } });

    currentUser.data = { ...currentUser.data, displayName: "Alice B" };
    rerender(<ProfileSettings />);

    expect(screen.getByLabelText("Bio")).toHaveValue("Typing");
    currentUser.data = { ...currentUser.data, displayName: "Alice" };
  });

  it("keeps text typed during a save as unsaved changes", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent = vi.fn();
    answerProfileUpdate(sent, gate);
    renderProfile(restrictedClient({}));
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "One" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "One two" } });
    release();

    expect(await screen.findByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Bio")).toHaveValue("One two");
  });

  it("announces Saved politely and drops a failed save's error on the next edit", async () => {
    server.use(
      http.post("*/api", async ({ request }) => {
        const body = (await request.json()) as { operationName?: string };
        if (body.operationName !== "UpdateMyProfile") return undefined;
        return HttpResponse.json({ errors: [{ message: "Name taken" }] });
      }),
    );
    renderProfile(restrictedClient({}));
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Hi there" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Unsaved changes");
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("marks the Status row for the Settings search", () => {
    renderProfile(restrictedClient({}));
    expect(screen.getByText("Status")).toHaveAttribute("data-settings-anchor", "profile.status");
  });

  it("sends an emptied bio as an empty string", async () => {
    currentUser.data = { ...currentUser.data, bio: "Old bio" };
    const sent = vi.fn();
    answerProfileUpdate(sent);
    renderProfile(restrictedClient({}));
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent).toHaveBeenCalledWith({ input: { bio: "" } });
    currentUser.data = { ...currentUser.data, bio: null };
  });

  it("shows no Saved after a picture upload, only a toast", async () => {
    const success = vi.spyOn(toast, "success").mockImplementation(() => undefined as never);
    server.use(
      http.post("*/api/files/avatar", () =>
        HttpResponse.json({ url: "/api/files/avatars/u1/avatar.png" }),
      ),
    );
    answerProfileUpdate(vi.fn());
    const { container } = renderProfile(restrictedClient({}));
    const photo = new File([new Uint8Array(10)], "p.png", { type: "image/png" });
    fireEvent.change(filePicker(container)!, { target: { files: [photo] } });

    await waitFor(() => expect(success).toHaveBeenCalledWith("Picture updated"));
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    success.mockRestore();
  });

  it("opens the status menu from the Status line", async () => {
    renderProfile(restrictedClient({}));
    expect(screen.getByText("No status")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change…" }));
    await waitFor(() => expect(useAppDialogStore.getState().dialog).toBe("status"));
    useAppDialogStore.getState().close();
  });
});
