import { useState, useRef, useEffect, useMemo, type RefObject } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { useSendMessageMutation } from "../api/useMessages";
import {
  refreshThreadAfterReply,
  useReplyToMessageMutation,
} from "../../threads/api/useReplyToMessage";
import { useAttachmentUploads } from "../api/useAttachmentUploads";
import { attachmentProblem } from "../api/attachmentTypes";
import { AttachmentRetries } from "./AttachmentRetries";
import { useCommands, useExecuteCommandMutation } from "../../commands/api/useCommands";
import { commandContextIn } from "../../commands/runtime/commandContext";
import { runComposerPipe } from "../../commands/runtime/composerCommand";
import { pipeStageCommandId } from "../../commands/runtime/pipeStages";
import { queryKeys } from "../../../core/query/keys";
import { replaceShortcodes } from "../utils/emojiShortcodes";
import { isSlashCommand } from "../utils/slashCommands";
import { cn } from "../../../shared/ui/cn";
import { toast } from "../../../shared/toast/useToastStore";
import { threadDraftKey, useDraftStore } from "../state/useDraftStore";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { useTypingIndicator } from "../hooks/useTypingIndicator";
import { useServerMembers } from "../../workspaces/api/useServerMembers";
import { useMemberLookup } from "../../workspaces/hooks/useMemberLookup";
import { useConversation } from "../../conversations/api/useConversation";
import { JoinChannelBar } from "../../conversations/components/JoinChannelBar";
import { ArchivedConversationBar } from "../../conversations/components/ArchivedConversationBar";
import { PostingRestrictedBar } from "../../conversations/components/PostingRestrictedBar";
import { useChannelPosting } from "../../conversations/api/useChannelPosting";
import { postingAllows } from "../../conversations/utils";
import { SuccessorOffer } from "../../relay/components/SuccessorOffer";
import { CONVERSATION_ARCHIVED, NOT_FOUND } from "../../conversations/errors";
import {
  FORBIDDEN,
  graphqlErrorCode,
  graphqlErrorMessage,
  NETWORK_ERROR_MESSAGE,
  retryAfterSeconds,
  SERVER_FAULT_MESSAGE,
} from "../../../core/graphql/errors";
import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { slowModeWaitMessage } from "../../conversations/api/useSlowMode";
import { useCanModerate } from "../../workspaces/api/useMyServerRole";
import { useMyTimeout } from "../../workspaces/hooks/useMyTimeout";
import { useMyTimeoutReason } from "../../workspaces/hooks/useMyTimeoutReason";
import { noteTimedOutError } from "../../workspaces/state/useTimeoutStore";
import { useSlowModeStore } from "../state/useSlowModeStore";
import { useOfflineStore } from "../../offline/state/useOfflineStore";
import { useServerFeature } from "../../updater/hooks/useServerFeature";
import { useServerInfo } from "../../updater/hooks/useServerInfo";
import { limitReachedText, utf8Bytes } from "../../limits/limits";
import { reportFeatureDisabled } from "../../../core/query/queryClient";
import { ComposerInput } from "./ComposerInput";
import {
  MessageBytesCounter,
  OfflineComposerNotice,
  SlowModeIndicator,
  TimedOutBanner,
} from "./ComposerNotices";
import { FilePreviewBar } from "./FilePreviewBar";
import { ReplyBar } from "./ReplyBar";
import { useReplyTargetStore, type ReplyTarget } from "../state/useReplyTargetStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { markSaidHello } from "../../home/saidHello";
import type { SendBlock } from "../../e2ee/hooks/useE2eeConversation";
import { EncryptedSendError, EncryptedUploadError, sendEncrypted } from "../../e2ee/runtime/send";
import { replaceMentions, toPrincipalMentions } from "../../e2ee/utils/content";
import {
  startDirectMessage,
  type StartedDirectMessage,
} from "../../conversations/api/startDirectMessage";
import { selectDirectConversation } from "../../conversations/state/directSelection";
import { NotReadyError } from "../../relay/conversations/startDirect";
import { composerShown, directDraftKey, directOpening } from "../../conversations/state/openDirect";
import { EncryptedConversationError, PinnedEncryptedError } from "../../e2ee/runtime/pins";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useViewerId } from "../../workspaces/state/viewerId";
import { useChatView, useChatViewApi } from "../../chat-view/useChatView";
import { useShellStore, type DirectDraft } from "../../../shell/state/useShellStore";
import { detectPlatform } from "../../../core/runtime/runtime";
import { LeadBox } from "../../agents/leadBox/LeadBox";
import {
  leadBoxRefusal,
  offeredTeams,
  readAtLine,
  readLeadLine,
  type AtLine,
  type OfferedLead,
  type OfferedTeam,
} from "../../agents/leadBox/leadTeams";
import { LeadStrip } from "../../agents/leadBox/LeadStrip";
import { NamedLeadDialog } from "../../agents/leadBox/NamedLeadDialog";
import { mentionsPerson, peopleNamed, type NamedPerson } from "../../agents/leadBox/namedPeople";
import { RunningLeadBox } from "../../agents/leadBox/RunningLeadBox";
import { useLeadBoxStore, type LeadBox as Box } from "../../agents/leadBox/useLeadBoxStore";
import { useOfferedLeads } from "../../agents/leadBox/useOfferedLeads";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";

interface PendingFile {
  file: File;
  previewUrl: string | null;
}

/** A draft direct message: its first message creates the conversation. */
export interface ComposerDraft {
  target: DirectDraft;
  /** Whether the draft tells the person its messages will be end-to-end encrypted. */
  encrypted: boolean;
}

/** The thread a reply composer answers in. */
export interface ComposerThread {
  rootMessageId: string;
  /** The thread's id once it exists; null before its first reply. */
  threadId: string | null;
}

const NO_TEAMS: OfferedTeam[] = [];
const NO_LEADS: OfferedLead[] = [];

/** A message that starts with an agent team's or a running lead's name, held until answered for. */
interface HeldMessage {
  /** The key of the box it was written in. */
  textKey: string;
  /** The text as it was held, which is what an answer is for. */
  text: string;
  /** The name it starts with, as typed. */
  name: string;
  line: AtLine;
  /** The people of that name whom it can mention. */
  people: NamedPerson[];
}

/** Whether `text` is a `/lead` line or the start of one, which announces no typing. */
function isLeadTyped(text: string): boolean {
  return text !== "" && ("/lead".startsWith(text.toLowerCase()) || readLeadLine(text, []) !== null);
}

type ComposerProps = {
  workspaceId: string;
  /** Set in an end-to-end encrypted conversation: messages go through the encrypted path. */
  encryption?: { sendBlock: SendBlock };
} & (
  | { conversationId: string; draft?: undefined; thread?: ComposerThread }
  | { conversationId?: undefined; draft: ComposerDraft; thread?: undefined }
);

/** The box a lead was started from or left, whose place the composer takes. */
interface LeadBoxLeft {
  /** Whether the box had the focus, which the composer then takes. */
  focused: boolean;
}

/** The props of a composer in a conversation or a thread, where a lead can be started. */
type AddressableProps = Extract<ComposerProps, { conversationId: string }>;

/**
 * The composer of a conversation or a thread, or the lead box in its place while the person has
 * addressed it to an agent team or a running lead. In an encrypted conversation it is always the
 * composer. The leads started from there are listed above it.
 */
function AddressableComposer(props: AddressableProps) {
  const { workspaceId, conversationId, thread, encryption } = props;
  const textKey = thread ? threadDraftKey(conversationId, thread.rootMessageId) : conversationId;
  // The session the box writes to, `null` for a new lead, and nothing without a box.
  const addressedTo = useLeadBoxStore((s) => s.boxes[textKey]?.sessionKey);
  const addressed = addressedTo !== undefined && !encryption;
  const leftRef = useRef<LeadBoxLeft | null>(null);
  // Another conversation's composer starts afresh.
  useEffect(
    () => () => {
      leftRef.current = null;
    },
    [textKey],
  );
  useEffect(() => {
    if (addressed) leftRef.current = { focused: false };
  }, [addressed, addressedTo, textKey]);

  const rootMessageId = thread?.rootMessageId ?? null;
  const AddressedBox = addressedTo === null ? LeadBox : RunningLeadBox;
  return (
    <>
      {!encryption && (
        <LeadStrip
          workspaceId={workspaceId}
          conversationId={conversationId}
          rootMessageId={rootMessageId}
        />
      )}
      {addressed ? (
        <AddressedBox
          key={`${textKey} ${addressedTo}`}
          workspaceId={workspaceId}
          conversationId={conversationId}
          textKey={textKey}
          rootMessageId={rootMessageId}
          onHandBack={() => {
            leftRef.current = { focused: true };
          }}
        />
      ) : (
        <MessageComposer {...props} leadBoxLeft={leftRef} />
      )}
    </>
  );
}

/**
 * The composer, or the bar that replaces it: an archived conversation is read-only, a public
 * channel the viewer has not joined offers Join instead, and a channel only its owner and
 * moderators post in says so to everyone else. A draft direct message has no conversation yet
 * and always gets the composer.
 */
export function Composer(props: ComposerProps) {
  const { workspaceId, encryption } = props;
  const { data: conversation } = useConversation(workspaceId, props.conversationId);
  const posting = useChannelPosting(workspaceId, conversation);
  const canModerate = useCanModerate(workspaceId);

  if (props.draft) {
    return <MessageComposer workspaceId={workspaceId} draft={props.draft} />;
  }
  const { conversationId } = props;
  if (conversation?.isArchived) {
    return <ArchivedConversationBar workspaceId={workspaceId} conversation={conversation} />;
  }
  if (
    conversation &&
    conversation.conversationType === ConversationTypeEnum.CHANNEL &&
    !conversation.isMember
  ) {
    return <JoinChannelBar workspaceId={workspaceId} conversation={conversation} />;
  }
  if (!postingAllows(posting, canModerate, "message")) {
    return <PostingRestrictedBar allowsThreads={posting.allowsThreads} />;
  }
  return (
    <>
      <SuccessorOffer workspaceId={workspaceId} conversationId={conversationId} />
      <AddressableComposer
        workspaceId={workspaceId}
        conversationId={conversationId}
        encryption={encryption}
      />
    </>
  );
}

/**
 * The thread pane's reply box: the message composer with mentions, emoji and attachments,
 * sending each message as a reply in `thread`. The pane decides whether it is shown.
 */
export function ThreadComposer(props: {
  workspaceId: string;
  conversationId: string;
  thread: ComposerThread;
  encryption?: { sendBlock: SendBlock };
}) {
  return <AddressableComposer {...props} />;
}

function MessageComposer(
  props: ComposerProps & {
    /** The lead box this composer took the place of, if it did. */
    leadBoxLeft?: RefObject<LeadBoxLeft | null>;
  },
) {
  const { workspaceId, conversationId, encryption, draft, thread, leadBoxLeft } = props;
  const view = useChatViewApi();
  // Where the unsent text is kept: the conversation, the thread, or a key of the draft's own.
  const textKey = props.draft
    ? directDraftKey(props.draft.target)
    : thread
      ? threadDraftKey(props.conversationId, thread.rootMessageId)
      : props.conversationId;
  const [text, setText] = useState("");
  const textKeyRef = useRef(textKey);
  textKeyRef.current = textKey;
  const encryptedRef = useRef(false);
  encryptedRef.current = Boolean(encryption);
  const submitting = useRef(false);
  const [isSending, setIsSending] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const pendingFilesRef = useRef(pendingFiles);
  pendingFilesRef.current = pendingFiles;
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  // Set while a draft's conversation is being created and its first message sent.
  const [isStarting, setIsStarting] = useState(false);
  const startingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Set by the box while Esc has closed its command list: the line is then sent as text.
  const commandListClosedRef = useRef(false);
  const [held, setHeld] = useState<HeldMessage | null>(null);
  // The held message until its first answer, which is the only one that counts.
  const heldRef = useRef<HeldMessage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Maps the text after `@` of each picked mention (username or handle) to its user id
  const mentionMapRef = useRef<Map<string, string>>(new Map());
  const qc = useQueryClient();
  const send = useSendMessageMutation();
  const reply = useReplyToMessageMutation();
  const uploads = useAttachmentUploads(workspaceId, conversationId);
  // `draftStore` is a module-level Zustand store reference — it is stable across
  // renders and does not need to appear in hook dependency arrays.
  const draftStore = useDraftStore;
  const executeCommand = useExecuteCommandMutation();
  const { data: paletteCommands } = useCommands("PALETTE", {
    workspaceId: useChatView((s) => s.workspaceId) ?? undefined,
  });
  // A thread reply does not announce typing in the conversation.
  const { handleKeystroke, markSent } = useTypingIndicator(
    workspaceId,
    thread ? undefined : conversationId,
  );
  const { data: serverMembers } = useServerMembers(workspaceId);
  const memberLookup = useMemberLookup(workspaceId);
  // Members as the mention list offers them: by the handle that reads, never an `r_…` name.
  const { data: conversation } = useConversation(workspaceId, conversationId);
  // A bot is offered only in a conversation it was added to.
  const mentionMembers = useMemo(
    () =>
      serverMembers
        ?.filter((m) => !m.isBot || conversation?.memberIds.includes(m.userId))
        .map((m) => {
          const info = memberLookup.resolve(m.userId);
          return {
            userId: m.userId,
            username: m.username,
            mention: info.handleView?.shown.slice(1) ?? null,
            handle: info.handleView?.copied.slice(1) ?? null,
            displayName: m.displayName,
            avatarUrl: m.avatarUrl,
            isBot: m.isBot,
          };
        }),
    [serverMembers, memberLookup, conversation?.memberIds],
  );

  /** The picked mentions, and every member's whole handle typed out, to user ids. */
  function mentionsToSend(): Map<string, string> {
    const mentions = new Map<string, string>();
    for (const m of mentionMembers ?? []) if (m.handle) mentions.set(m.handle, m.userId);
    for (const [name, userId] of mentionMapRef.current) mentions.set(name, userId);
    return mentions;
  }
  const projects = useProjectsStore((s) => s.projects);
  const inDirectSpace = useIsDirectSpace(workspaceId);
  const teams = useMemo(
    () => (conversationId ? offeredTeams(projects, workspaceId, conversationId) : NO_TEAMS),
    [projects, workspaceId, conversationId],
  );
  const leads = useOfferedLeads(workspaceId, conversationId ?? "");
  const currentUserId = useViewerId(workspaceId);
  const sendBlocked = Boolean(encryption?.sendBlock);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  // A timed-out viewer reads but cannot write; slow mode spaces out members' messages
  // (Owner/Moderator are exempt). The server enforces both.
  const timedOutUntil = useMyTimeout(workspaceId);
  const timedOutReason = useMyTimeoutReason(workspaceId, timedOutUntil);
  const offline = useOfflineStore((s) => s.offline);
  const isModerator = useCanModerate(workspaceId);
  const slowModeSeconds = conversation?.slowModeSeconds ?? 0;
  const slowModeBlockedUntil = useSlowModeStore((s) =>
    conversationId ? s.blockedUntil[conversationId] : undefined,
  );
  // Without attachments on the server, the composer offers no attach button and takes no drop.
  const attachments = useServerFeature("attachments").enabled;
  // The instance's cap on a message's text in UTF-8 bytes; null without one.
  const byteCap = useServerInfo().limits?.messageBytes ?? null;
  const textBytes = byteCap === null ? 0 : utf8Bytes(text.trim());
  // The timeline message the conversation's composer replies to; never in a thread or a draft.
  const replyTarget = useReplyTargetStore((s) =>
    conversationId && !thread && !draft ? s.targets[conversationId] : undefined,
  );

  // Load the unsent text on mount and when the conversation (or draft) changes
  useEffect(() => {
    const saved = draftStore.getState().getDraft(textKey);
    setText(saved);
    mentionMapRef.current = new Map();
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      if (saved) {
        textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
      }
    }
    const input = textareaRef.current;
    // The composer of a direct message just opened takes the focus, with what was typed meanwhile.
    if (!thread && composerShown(textKey)) input?.focus();
    if (leadBoxLeft?.current?.focused) input?.focus();
    // Another box's line, which Esc made text, does not make this one text.
    commandListClosedRef.current = false;
    return () => {
      heldRef.current = null;
      setHeld(null);
      // Flush any pending debounced save when switching away
      if (debounceRef.current) clearTimeout(debounceRef.current);
      // A box addressed to a lead holds the text now, which is no message's draft.
      if (useLeadBoxStore.getState().boxes[textKey] && !encryptedRef.current) {
        draftStore.getState().clearDraft(textKey);
      } else {
        draftStore.getState().setDraft(textKey, input?.value ?? saved);
      }
    };
    // draftStore is a stable module-level reference and does not need to be a dependency.
  }, [textKey]);

  // The thread's reply box takes focus when the thread opens, not when it takes a lead box's place:
  // the person may be writing elsewhere by then.
  const threadRoot = thread?.rootMessageId;
  useEffect(() => {
    if (threadRoot && !leadBoxLeft?.current) textareaRef.current?.focus();
  }, [threadRoot, leadBoxLeft]);

  // Debounced draft save
  const saveDraftDebounced = useMemo(
    () => (draftText: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        draftStore.getState().setDraft(textKey, draftText);
      }, 500);
    },
    // draftStore is a stable module-level reference and does not need to be a dependency.
    [textKey],
  );

  /**
   * Shows the server's message for a failed send, or that the server could not be reached or
   * failed; any other error reads `fallback`. An archived (or no longer visible)
   * conversation also refetches, so the composer flips to the archived bar, and so does a
   * refused one, whose channel may have just been closed to the viewer's posts. Unsent drafts stay
   * in the composer until the server accepts the message.
   */
  function handleSendError(err: unknown, fallback: string) {
    if (reportFeatureDisabled(err, qc)) return;
    const code = graphqlErrorCode(err);
    const waitSeconds = retryAfterSeconds(err);
    if (conversationId && waitSeconds !== undefined && slowModeSeconds > 0 && !isModerator) {
      useSlowModeStore.getState().markRateLimited(conversationId, waitSeconds);
      toast.error(slowModeWaitMessage(waitSeconds));
    } else {
      const message = graphqlErrorMessage(err, fallback);
      const readable =
        code !== undefined || message === NETWORK_ERROR_MESSAGE || message === SERVER_FAULT_MESSAGE;
      if (err instanceof EncryptedConversationError || err instanceof PinnedEncryptedError) {
        toast.error(err.message);
      } else {
        toast.error(readable ? message : fallback);
      }
    }
    if (noteTimedOutError(workspaceId, err)) {
      qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
    }
    if (code === CONVERSATION_ARCHIVED || code === NOT_FOUND || code === FORBIDDEN) {
      refetchConversation();
    }
  }

  /** Refuses `sent` when its text is over the instance's byte cap; the composer keeps it. */
  function refuseOverByteCap(sent: string): boolean {
    if (byteCap === null || utf8Bytes(sent) <= byteCap) return false;
    toast.error(limitReachedText(byteCap, "bytes of text per message"));
    return true;
  }

  /** Records a sent message: lifts the typing throttle and starts any slow-mode wait. */
  function noteSent() {
    markSent();
    markSaidHello(useAuthStore.getState().session?.userId);
    if (conversationId && slowModeSeconds > 0 && !isModerator) {
      useSlowModeStore.getState().markSent(conversationId, slowModeSeconds);
    }
  }

  function refetchConversation(id: string | undefined = conversationId) {
    if (id) qc.invalidateQueries({ queryKey: queryKeys.conversation(workspaceId, id) });
  }

  /**
   * Whether the app has moved on from where this composer writes: a direct message is opening,
   * or another workspace, conversation or draft is open than the one the composer was drawn
   * for. A thread's reply box writes to its own thread and is never stale. In a small window only
   * the conversation that window shows counts.
   */
  function targetIsStale(): boolean {
    if (thread) return false;
    if (view.windowId !== null) {
      const shown = view.getState();
      return shown.workspaceId !== workspaceId || shown.conversationId !== conversationId;
    }
    if (directOpening()) return true;
    const openWorkspace = useWorkspaceStore.getState().workspaceId;
    if (openWorkspace !== null && openWorkspace !== workspaceId) return true;
    const { selectedConversationId, draftDirect } = useShellStore.getState();
    if (draft) {
      return (
        selectedConversationId !== null ||
        (draftDirect !== null && directDraftKey(draftDirect) !== textKey)
      );
    }
    return (
      draftDirect !== null ||
      (selectedConversationId !== null && selectedConversationId !== conversationId)
    );
  }

  const desktop = detectPlatform() === "desktop";
  const refusalWith = (hasTeams: boolean) =>
    leadBoxRefusal({
      desktop,
      conversation: conversation && {
        conversationType: conversation.conversationType,
        encryptedAt: encryption ? "encrypted" : conversation.encryptedAt,
      },
      inDirectSpace,
      hasTeams,
    });
  /** Why no lead starts from this box, or `null` when one can. */
  const leadRefusal = refusalWith(teams.length > 0);
  /** Why this box neither starts a lead nor writes to one, or `null` when it can. */
  const atRefusal = refusalWith(teams.length > 0 || leads.length > 0);

  /** Says that a lead gets no files when some are attached, and returns whether it did. */
  function refuseFilesForLead(): boolean {
    if (pendingFiles.length === 0) return false;
    toast.info("Leads can't get files yet. Remove the files first.");
    return true;
  }

  /** Addresses the box to a lead: its text becomes that lead's and no message's draft. */
  function addressBox(
    to: Pick<Box, "projectId" | "teamId"> & { sessionKey?: string },
    task: string,
  ) {
    if (refuseFilesForLead()) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    draftStore.getState().clearDraft(textKey);
    setText("");
    // The draft saved when this composer goes is read from the field.
    if (textareaRef.current) textareaRef.current.value = "";
    useLeadBoxStore.getState().open(textKey, to, task);
  }

  /** Addresses the box to a new lead of a team, with its task so far. */
  function openLeadBox({ projectId, teamId }: OfferedTeam, task: string) {
    addressBox({ projectId, teamId }, task);
  }

  /** Addresses the box to a running lead, with what is written for it so far. */
  function openRunningLeadBox({ projectId, teamId, sessionKey }: OfferedLead, text: string) {
    addressBox({ projectId, teamId, sessionKey }, text);
  }

  /** Whether `value` can only be meant for a lead, so that typing it is not announced. */
  function isForLead(value: string): boolean {
    if (isLeadTyped(value)) return true;
    const name = readAtLine(value.trimStart(), teams, leads)?.name ?? null;
    return name !== null && peopleNamed(name, mentionMembers ?? []).length === 0;
  }

  /**
   * Holds a message that starts with the name of an agent team or a running lead, which the person
   * did not pick as a person's, and asks what it is. Nothing of it is sent before the answer.
   *
   * @returns Whether the message is held.
   */
  function holdNamedLead(line: string): boolean {
    if (heldRef.current) return true;
    // A conversation still loading may be a channel, so its messages are held like one's.
    const loading = desktop && Boolean(conversationId) && !conversation && !encryption;
    if (atRefusal !== null && (!loading || inDirectSpace)) return false;
    const at = readAtLine(line, teams, leads);
    if (!at || at.name === null) return false;
    const { name } = at;
    const members = mentionMembers ?? [];
    if (mentionsPerson(line, name, mentionMapRef.current.keys(), members)) return false;
    // A name that runs on, as in `@name:more`, mentions nobody.
    const people = peopleNamed(name, members).filter(
      ({ userId }) => replaceMentions(line, new Map([[name, userId]]), () => "") !== line,
    );
    const message = { textKey, text, name, line: at, people };
    heldRef.current = message;
    setHeld(message);
    return true;
  }

  /**
   * Closes the question about the held message.
   *
   * @returns Whether this answer counts: it is the first, and the text is still what was held.
   */
  function answerHeld(): boolean {
    const asked = heldRef.current;
    heldRef.current = null;
    setHeld(null);
    return (
      asked !== null &&
      asked.textKey === textKey &&
      asked.text === text &&
      textareaRef.current?.value === text
    );
  }

  /** Sends the held message with the name it starts with as a mention of `userId`. */
  async function sendAsMention(name: string, userId: string) {
    if (!answerHeld()) return;
    const mentions = mentionMapRef.current;
    mentions.set(name, userId);
    await handleSubmit(true);
    // The answer was for this send only: a message that did not go out is asked about again.
    mentions.delete(name);
  }

  /** Opens the box of the lead the held message is for, unless no lead gets anything from here. */
  function openHeld(open: () => void) {
    if (!answerHeld()) return;
    if (atRefusal !== null) toast.info(atRefusal);
    else open();
  }

  /**
   * Takes a `/lead` line, which is never sent: it addresses the box to the team it names, or says
   * why it can't and keeps the text.
   *
   * @returns Whether the text is such a line; one whose list Esc closed is text like any other.
   */
  function takeLeadLine(line: string): boolean {
    const lead = commandListClosedRef.current ? null : readLeadLine(line, teams);
    if (!lead) return false;
    const [only, ...others] = lead.matches;
    if (leadRefusal !== null) toast.info(leadRefusal);
    else if (refuseFilesForLead()) return true;
    else if (only && others.length === 0) openLeadBox(only.team, only.task);
    else toast.info("Pick one of your teams from the list.");
    return true;
  }

  /**
   * Sends what the box holds, one send at a time.
   *
   * @param answered - Whether the person already answered what a message naming a team or a lead is.
   */
  async function handleSubmit(answered = false) {
    if (submitting.current) return;
    submitting.current = true;
    setIsSending(true);
    try {
      await submit(answered);
    } finally {
      submitting.current = false;
      setIsSending(false);
    }
  }

  /** Whether `line` is a pipe (`/a | b`) that starts with a command this app knows. */
  function isKnownPipe(line: string): boolean {
    if (!line.startsWith("/") || !line.includes("|")) return false;
    const first = pipeStageCommandId(line.slice(1).split("|")[0]);
    return Boolean(paletteCommands?.some((cmd) => cmd.id === first));
  }

  async function submit(answered: boolean) {
    if (takeLeadLine(text.trim())) return;
    if (!answered && holdNamedLead(text.trim())) return;
    const replyTo = replyTarget;
    if (timedOutUntil || offline) return;
    for (const { file } of pendingFiles) {
      const problem = attachmentProblem(file, Boolean(encryption || draft?.encrypted));
      if (problem) {
        toast.error(problem);
        return;
      }
    }
    const unsentText = text;
    draftStore.getState().setDraft(textKey, unsentText);
    const trimmed = text.trim();
    if (!trimmed && pendingFiles.length === 0) return;
    // Text typed while the app switches conversations stays here unsent, never going to the
    // conversation being left.
    if (targetIsStale()) {
      toast.info("Not sent: another conversation is opening.", {
        description: "Your text is kept unsent.",
      });
      return;
    }

    // Detect piped slash commands: `/cmd1 | cmd2 | cmd3`
    if (!thread && !commandListClosedRef.current && isKnownPipe(trimmed)) {
      setText("");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      draftStore.getState().clearDraft(textKey);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      await runComposerPipe(
        trimmed,
        paletteCommands,
        (input) => executeCommand.mutateAsync(input),
        commandContextIn(view),
      );
      return;
    }

    // Detect slash commands
    if (!thread && trimmed) {
      const matchedCommand = isSlashCommand(trimmed);
      if (matchedCommand?.handler) {
        const args = trimmed.slice(matchedCommand.command.length).trim();
        if (args) {
          matchedCommand.handler(args, commandContextIn(view));
          setText("");
          if (debounceRef.current) clearTimeout(debounceRef.current);
          draftStore.getState().clearDraft(textKey);
          if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
          }
          return;
        }
      }
    }

    if (draft) {
      await submitDraft(draft, unsentText, trimmed);
      return;
    }
    if (!conversationId) return;
    if (encryption) {
      await submitEncrypted(unsentText, trimmed, conversationId, replyTo);
      return;
    }
    await submitPlain(unsentText, trimmed, conversationId, replyTo);
  }

  /**
   * The first message of a draft direct message: creates the conversation, sends the message
   * there and opens it. When either step fails the text stays and so does the draft.
   */
  async function submitDraft(composerDraft: ComposerDraft, unsentText: string, trimmed: string) {
    if (startingRef.current || refuseOverByteCap(replaceShortcodes(trimmed))) return;
    startingRef.current = true;
    setIsStarting(true);
    try {
      let started: StartedDirectMessage;
      try {
        started = await startDirectMessage(composerDraft.target);
      } catch (err) {
        // Someone on another relay who cannot receive encrypted messages is named.
        if (err instanceof NotReadyError) toast.error(err.message);
        else handleSendError(err, "Failed to start the conversation");
        return;
      }
      const { workspaceId: spaceId, conversationId: id, encrypted } = started;
      if (composerDraft.encrypted && !encrypted) {
        // The draft said encrypted, and the server handed back an existing plaintext DM: the
        // text moves there unsent, for the person to decide.
        draftStore.getState().setDraft(id, unsentText);
        draftStore.getState().clearDraft(textKey);
        if (textareaRef.current) textareaRef.current.value = "";
        toast.error(
          "Not sent: your conversation with this person is not end-to-end encrypted. Your message waits there.",
        );
        openStarted(composerDraft.target, spaceId, id);
        return;
      }
      const sent = encrypted
        ? await submitEncrypted(unsentText, trimmed, id)
        : await submitPlain(unsentText, trimmed, id);
      if (!sent) return;
      openStarted(composerDraft.target, spaceId, id);
    } finally {
      startingRef.current = false;
      setIsStarting(false);
    }
  }

  /**
   * Opens the conversation a draft became, which drops the draft, and names it in the way back
   * to the workspace the draft was opened from. A plugin panel opened while the first message
   * was sending stays open.
   */
  function openStarted(target: DirectDraft, spaceId: string, id: string) {
    qc.invalidateQueries({ queryKey: queryKeys.conversations(spaceId) });
    const options = { keepPluginPanel: true };
    if ("spaceId" in target) {
      selectDirectConversation(spaceId, id, options);
      useShellStore.getState().adoptDirectOrigin(spaceId, id);
    } else {
      useShellStore.getState().setSelectedConversationId(id, options);
    }
  }

  /** Clears only the delivered draft; newer text and file selections remain. */
  function clearSent(sentText: string, sentFiles: PendingFile[]) {
    if (draftStore.getState().getDraft(textKey) === sentText)
      draftStore.getState().clearDraft(textKey);
    sentFiles.forEach(({ previewUrl }) => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    });
    setPendingFiles((current) => current.filter((file) => !sentFiles.includes(file)));
    if (textKeyRef.current !== textKey) return;
    if (textareaRef.current?.value === sentText) {
      setText("");
      mentionMapRef.current = new Map();
      if (debounceRef.current) clearTimeout(debounceRef.current);
      draftStore.getState().clearDraft(textKey);
      textareaRef.current.style.height = "auto";
    }
    if (conversationId && !thread) useUnreadStore.getState().clearWatermark(conversationId);
  }

  /** Drops the reply target `replyTo` once its message went out, unless another replaced it. */
  function clearSentReply(replyTo: ReplyTarget | undefined) {
    if (!replyTo || !conversationId) return;
    const store = useReplyTargetStore.getState();
    if (store.targets[conversationId]?.messageId === replyTo.messageId) store.clear(conversationId);
  }

  /**
   * Sends plaintext once, as a reply to `replyTo` when set; file failures retain an upload retry
   * for the delivered message.
   */
  async function submitPlain(
    unsentText: string,
    trimmed: string,
    target: string,
    replyTo?: ReplyTarget,
  ) {
    let processed = trimmed ? replaceShortcodes(trimmed) : "";
    processed = replaceMentions(processed, mentionsToSend(), (userId) => `<@${userId}>`);
    if (refuseOverByteCap(processed)) return false;
    const selected = pendingFiles;
    let messageId: string;
    try {
      messageId = thread
        ? (
            await reply.mutateAsync({
              serverId: workspaceId,
              conversationId: target,
              rootMessageId: thread.rootMessageId,
              text: processed,
            })
          ).replyToMessage.id
        : (
            await send.mutateAsync({
              workspaceId,
              conversationId: target,
              text: processed,
              parentMessageId: replyTo?.messageId,
            })
          ).sendMessage.id;
    } catch (err) {
      handleSendError(err, "Failed to send message");
      return false;
    }
    clearSent(unsentText, selected);
    clearSentReply(replyTo);
    noteSent();
    if (selected.length > 0) {
      setIsUploading(true);
      try {
        await uploads.run({
          workspaceId,
          conversationId: target,
          messageId,
          files: selected.map(({ file }) => ({ file })),
        });
      } finally {
        setIsUploading(false);
      }
    }
    textareaRef.current?.focus();
    return true;
  }

  /**
   * Send through the encrypted path: mentions as principal tokens, files encrypted first, as a
   * reply to `replyTo` when set. Returns whether the message went out.
   */
  async function submitEncrypted(
    unsentText: string,
    trimmed: string,
    target: string,
    replyTo?: ReplyTarget,
  ) {
    if (sendBlocked) return false;
    const members = serverMembers ?? [];
    const principalOf = (userId: string) => members.find((m) => m.userId === userId)?.principalId;
    const text = trimmed ? replaceShortcodes(trimmed) : "";
    const body = toPrincipalMentions(text, mentionsToSend(), principalOf);
    if (refuseOverByteCap(body)) return false;
    const selected = pendingFiles;
    const files = selected.map((pf) => pf.file);

    const me = members.find((m) => m.userId === currentUserId);
    setIsUploading(files.length > 0);
    try {
      await sendEncrypted(workspaceId, target, {
        body,
        files,
        author: {
          id: currentUserId ?? "",
          username: me?.username ?? "",
          displayName: me?.displayName ?? null,
          avatarUrl: me?.avatarUrl ?? null,
          principalId: me?.principalId ?? null,
        },
        ...(thread && { threadRootId: thread.rootMessageId, threadId: thread.threadId }),
        ...(replyTo && !thread && { replyTo: replyTo.messageId }),
      });
      clearSent(unsentText, selected);
      clearSentReply(replyTo);
      noteSent();
      if (thread) refreshThreadAfterReply(workspaceId, target, thread.rootMessageId);
      return true;
    } catch (err) {
      if (err instanceof EncryptedUploadError) {
        clearSent(unsentText, selected);
        clearSentReply(replyTo);
        noteSent();
        if (thread) refreshThreadAfterReply(workspaceId, target, thread.rootMessageId);
        uploads.remember(err.batch);
        if (!reportFeatureDisabled(err.cause, qc)) toast.error(err.message);
        return true;
      }
      const fallback = "Failed to send the encrypted message";
      if (err instanceof EncryptedSendError) {
        toast.error(err.message || fallback);
      } else {
        handleSendError(err, fallback);
      }
      return false;
    } finally {
      setIsUploading(false);
      textareaRef.current?.focus();
    }
  }

  /** Stages the files that can be sent; each one that cannot is refused with a toast. */
  function addFiles(files: FileList | File[]) {
    const encrypted = Boolean(encryption || draft?.encrypted);
    const accepted = Array.from(files).filter((file) => {
      const problem = attachmentProblem(file, encrypted);
      if (problem) toast.error(problem);
      return problem === null;
    });
    const arr = accepted.map((file) => ({
      file,
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    }));
    setPendingFiles((prev) => [...prev, ...arr]);
  }

  function removeFile(index: number) {
    setPendingFiles((prev) => {
      const removed = prev[index];
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }

  // Revoke all blob URLs on unmount
  useEffect(() => {
    return () => {
      pendingFilesRef.current.forEach((pf) => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
      });
    };
  }, []);

  function handleDragOver(e: React.DragEvent) {
    if (!attachments) return;
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
    if (!attachments) return;
    if (e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  }

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "relative flex flex-col border-t border-rim-line px-4 py-3",
          isDragOver && "bg-rim-accent/5 ring-2 ring-inset ring-rim-accent/30",
        )}
      >
        {timedOutUntil && <TimedOutBanner until={timedOutUntil} reason={timedOutReason} />}
        {offline && !timedOutUntil && <OfflineComposerNotice />}
        <SlowModeIndicator
          seconds={slowModeSeconds}
          blockedUntil={slowModeBlockedUntil}
          exempt={isModerator}
        />
        <AttachmentRetries uploads={uploads} />
        <FilePreviewBar pendingFiles={pendingFiles} onRemove={removeFile} />
        {replyTarget && conversationId && (
          <ReplyBar
            workspaceId={workspaceId}
            target={replyTarget}
            onCancel={() => useReplyTargetStore.getState().clear(conversationId)}
          />
        )}

        {attachments && (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        )}

        <fieldset
          disabled={Boolean(timedOutUntil) || sendBlocked}
          aria-label={timedOutUntil ? "Composer (disabled while timed out)" : undefined}
          className="m-0 min-w-0 border-0 p-0 disabled:opacity-50"
        >
          <ComposerInput
            text={text}
            onTextChange={setText}
            onSubmit={() => void handleSubmit()}
            onKeystroke={(value) => {
              if (!isForLead(value)) handleKeystroke(value);
            }}
            saveDraftDebounced={saveDraftDebounced}
            isSubmitting={isSending || isStarting}
            isUploading={isUploading}
            canSubmit={!offline && !!(text.trim() || pendingFiles.length > 0)}
            textareaRef={textareaRef}
            mentionMapRef={mentionMapRef}
            serverMembers={mentionMembers}
            onFilePickerOpen={attachments ? () => fileInputRef.current?.click() : undefined}
            variant={thread ? "thread" : "conversation"}
            commandListClosedRef={commandListClosedRef}
            leadTeams={leadRefusal === null ? teams : NO_TEAMS}
            onLead={openLeadBox}
            runningLeads={atRefusal === null ? leads : NO_LEADS}
            onRunningLead={openRunningLeadBox}
            onEscape={() => {
              if (!replyTarget || !conversationId) return false;
              useReplyTargetStore.getState().clear(conversationId);
              return true;
            }}
          />
        </fieldset>
        <MessageBytesCounter bytes={textBytes} cap={byteCap} />
      </form>
      {held?.textKey === textKey && (
        <NamedLeadDialog
          name={held.name}
          channelName={conversation?.title ?? "channel"}
          people={held.people}
          teams={held.line.teams.map(({ team }) => team)}
          leads={held.line.leads.map(({ lead }) => lead)}
          onPost={() => {
            if (answerHeld()) void handleSubmit(true);
          }}
          onMention={({ userId }) => void sendAsMention(held.name, userId)}
          onStart={(team) => openHeld(() => openLeadBox(team, held.line.teams[0].task))}
          onWrite={(lead) => openHeld(() => openRunningLeadBox(lead, held.line.leads[0].task))}
          onClose={() => {
            answerHeld();
            textareaRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
