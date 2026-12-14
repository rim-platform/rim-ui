import { useState, useRef, useCallback, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Loader2 } from "lucide-react";

import { useCurrentUser } from "../../workspaces/api/useCurrentUser";
import { useUpdateProfileMutation, uploadAvatar } from "../api/useUpdateProfile";
import { resizeImageToBlob } from "../utils/resizeImage";
import {
  errorSentence,
  FORBIDDEN,
  graphqlErrorCode,
  graphqlErrorMessage,
} from "../../../core/graphql/errors";
import { reportFeatureDisabled } from "../../../core/query/queryClient";
import { useProbationEnd, useProfileLock } from "../../limits/api/useProbation";
import { probationText } from "../../limits/limits";
import { FeatureOffNotice } from "../../updater/components/FeatureOffNotice";
import { useServerFeature } from "../../updater/hooks/useServerFeature";
import { refreshServerMedia, useServerMediaUrl } from "../../../shared/media/serverMedia";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { cn } from "../../../shared/ui/cn";
import { toast } from "../../../shared/toast";
import { formatDateTime } from "../../../shared/utils/formatTime";
import { firstLetter } from "../../../shared/utils/initials";

/** The largest picture file taken; it is resized to a small PNG before the upload. */
const MAX_PICTURE_FILE_BYTES = 10 * 1024 * 1024;

const FIELD_CLASS =
  "w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40 disabled:cursor-not-allowed disabled:opacity-50";

/** The profile picture at `src`, or `initial` while there is none. */
function AvatarFace({ src, initial }: { src: string | null; initial: string }) {
  return src ? (
    <img src={src} alt="Avatar" className="h-full w-full object-cover" />
  ) : (
    <span className="text-2xl font-medium text-rim-text-muted">{initial}</span>
  );
}

/** The profile fields a person edits and Save sends. */
interface ProfileFields {
  displayName: string;
  bio: string;
}

function sameFields(a: ProfileFields, b: ProfileFields): boolean {
  return a.displayName.trim() === b.displayName.trim() && a.bio.trim() === b.bio.trim();
}

export function ProfileSettings() {
  const { data: user, isPending: userLoading } = useCurrentUser();
  const updateProfile = useUpdateProfileMutation();
  // The picture upload has its own mutation so it never turns on the form's "Saved".
  const updateAvatar = useUpdateProfileMutation();
  const qc = useQueryClient();
  // Without profile pictures on the server, the avatar shows the initial and uploads nothing.
  const avatars = useServerFeature("avatars");
  // A new account cannot set a picture, status or bio; a locked profile cannot change at all.
  const probationEnd = useProbationEnd();
  const lockedUntil = useProfileLock();
  const locked = lockedUntil !== null;
  const restricted = locked || probationEnd !== null;
  const restriction = lockedUntil
    ? `This server's operators locked your profile until ${formatDateTime(lockedUntil)}.`
    : probationEnd
      ? probationText("set a profile picture, bio or status", probationEnd)
      : null;

  // `baseline` is what the server last sent; `edits` holds only the fields the person changed.
  // A saved value stands in for the baseline until the profile is read again.
  const [edits, setEdits] = useState<Partial<ProfileFields>>({});
  const [saved, setSaved] = useState<{ user: unknown; values: Partial<ProfileFields> } | null>(
    null,
  );
  const [savedOk, setSavedOk] = useState(false);
  const fromServer: ProfileFields = { displayName: user?.displayName ?? "", bio: user?.bio ?? "" };
  const baseline: ProfileFields = {
    ...fromServer,
    ...(saved && saved.user === user ? saved.values : {}),
  };
  const draft: ProfileFields = { ...baseline, ...edits };
  const dirty = !sameFields(draft, baseline);
  const { displayName, bio } = draft;
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const avatarSrc = useServerMediaUrl(avatarPreview);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) setAvatarPreview(user.avatarUrl ?? null);
  }, [user]);

  const edit = useCallback((change: Partial<ProfileFields>) => {
    setSavedOk(false);
    setSaveError(null);
    setEdits((e) => ({ ...e, ...change }));
  }, []);

  // A `FORBIDDEN` change may mean the operators locked the profile since it was read.
  const refreshLockOnRefusal = useCallback(
    (err: unknown) => {
      if (graphqlErrorCode(err) === FORBIDDEN) {
        void qc.invalidateQueries({ queryKey: ["profileLock"] });
      }
    },
    [qc],
  );

  const handleAvatarClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleAvatarChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      if (!file.type.startsWith("image/")) {
        setAvatarError("Please select an image file.");
        return;
      }
      if (file.size > MAX_PICTURE_FILE_BYTES) {
        setAvatarError("Image must be under 10MB.");
        return;
      }

      setAvatarError(null);
      setAvatarUploading(true);

      try {
        const resized = await resizeImageToBlob(file, 256);
        const url = await uploadAvatar(resized);
        // Drop a locally cached copy before showing the uploaded picture.
        refreshServerMedia(url);
        setAvatarPreview(url);

        // Update profile with new avatar URL
        await updateAvatar.mutateAsync({ avatarUrl: url });
        toast.success("Picture updated");
      } catch (err) {
        // Profile pictures went off: every avatar reads as none, so the preview drops too.
        if (reportFeatureDisabled(err, qc)) {
          setAvatarPreview(null);
          return;
        }
        refreshLockOnRefusal(err);
        if (probationEnd) {
          setAvatarError(probationText("set a profile picture", probationEnd));
          return;
        }
        setAvatarError(errorSentence(err, "Avatar upload failed."));
      } finally {
        setAvatarUploading(false);
        // Reset input so same file can be selected again
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [updateAvatar, qc, refreshLockOnRefusal, probationEnd],
  );

  async function handleSave() {
    setSaveError(null);
    const sent = {
      displayName: draft.displayName.trim(),
      bio: draft.bio.trim(),
    };
    const input: { displayName?: string; bio?: string } = {};
    if (sent.displayName !== baseline.displayName.trim()) input.displayName = sent.displayName;
    // A restricted profile may clear its bio but not set one.
    if (sent.bio !== baseline.bio.trim() && (!restricted || sent.bio === "")) input.bio = sent.bio;
    try {
      await updateProfile.mutateAsync(input);
      setSaved({ user, values: input });
      setEdits((e) => {
        const rest = { ...e };
        if (rest.displayName?.trim() === input.displayName) delete rest.displayName;
        if (rest.bio?.trim() === input.bio) delete rest.bio;
        return rest;
      });
      setSavedOk(true);
    } catch (err) {
      setSavedOk(false);
      refreshLockOnRefusal(err);
      setSaveError(graphqlErrorMessage(err, "Failed to save profile."));
    }
  }

  if (userLoading) {
    return <p className="text-sm text-rim-text-muted">Loading profile...</p>;
  }

  const initial = firstLetter(user?.displayName ?? user?.username ?? "");

  return (
    <div className="space-y-6">
      <h2 className="text-base font-semibold text-rim-text">Profile</h2>

      {restriction && (
        <p
          role="note"
          data-testid="profile-restriction"
          className="rounded-lg bg-rim-accent/10 px-3 py-2 text-sm text-rim-text-muted"
        >
          {restriction}
        </p>
      )}

      {/* Avatar */}
      <div className="flex items-center gap-4">
        {avatars.enabled ? (
          <>
            <button
              type="button"
              onClick={handleAvatarClick}
              disabled={restricted}
              className="group relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-rim-panel-soft transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100"
              title="Change avatar"
            >
              <AvatarFace src={avatarSrc} initial={initial} />
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-enabled:group-hover:opacity-100">
                {avatarUploading ? (
                  <Loader2 className="h-5 w-5 animate-spin text-white" />
                ) : (
                  <Camera className="h-5 w-5 text-white" />
                )}
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={restricted}
              className="hidden"
              onChange={handleAvatarChange}
            />
            <div className="text-sm text-rim-text-muted">
              {!restricted && "Click to upload avatar. Max 10MB, images only."}
              {avatarError && <p className="mt-1 text-rim-danger">{avatarError}</p>}
            </div>
          </>
        ) : (
          <>
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-rim-panel-soft">
              <AvatarFace src={avatarSrc} initial={initial} />
            </div>
            <FeatureOffNotice feature="avatars" view={avatars} />
          </>
        )}
      </div>

      {/* Display name */}
      <div>
        <label
          htmlFor="profile-display-name"
          className="mb-1 block text-sm font-medium text-rim-text"
        >
          Display name
        </label>
        <input
          id="profile-display-name"
          type="text"
          maxLength={64}
          value={displayName}
          onChange={(e) => edit({ displayName: e.target.value })}
          disabled={locked}
          placeholder="Your display name"
          className={FIELD_CLASS}
        />
        <p className="mt-1 text-xs text-rim-text-faint">{displayName.length}/64</p>
      </div>

      {/* Status */}
      <div className="flex items-center gap-3 text-sm">
        <span data-settings-anchor="profile.status" className="font-medium text-rim-text">
          Status
        </span>
        <span className="text-rim-text-muted">{user?.statusText || "No status"}</span>
        <button
          type="button"
          onClick={() => void runCommandFromClick("people.set_status")}
          className="text-xs text-rim-accent hover:underline"
        >
          Change…
        </button>
      </div>

      {/* Bio */}
      <div>
        <label htmlFor="profile-bio" className="mb-1 block text-sm font-medium text-rim-text">
          Bio
        </label>
        <textarea
          id="profile-bio"
          maxLength={2000}
          rows={4}
          value={bio}
          onChange={(e) => edit({ bio: e.target.value })}
          disabled={restricted}
          placeholder="Tell others about yourself"
          className={cn(FIELD_CLASS, "resize-none")}
        />
        <p className="mt-1 text-xs text-rim-text-faint">{bio.length}/2000</p>
      </div>

      {/* Save */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || updateProfile.isPending || locked}
          className={cn(
            "rounded-lg bg-rim-text px-4 py-2 text-sm font-medium text-rim-panel transition hover:bg-rim-text/90 disabled:opacity-50",
          )}
        >
          {updateProfile.isPending ? "Saving…" : "Save"}
        </button>
        {savedOk && !dirty && !saveError && (
          <span role="status" className="text-sm text-rim-success">
            Saved
          </span>
        )}
        {dirty && !updateProfile.isPending && !saveError && (
          <span role="status" className="text-sm text-rim-text-muted">
            Unsaved changes
          </span>
        )}
        {saveError && (
          <span role="alert" className="text-sm text-rim-danger">
            {saveError}
          </span>
        )}
      </div>
    </div>
  );
}
