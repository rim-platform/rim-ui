import { create } from "zustand";

import { onVaultLock } from "../../../core/accountVault/accountVault";

/** The channel, or a message in it, a cloud task starts from. */
export interface SendToCloudSubject {
  workspaceId: string;
  workspaceName: string;
  conversationId: string;
  /** The channel's name as RIM knows it, without the "#". */
  channelName: string;
  /** The message the task starts from, or `null` for the channel's latest messages. */
  messageId: string | null;
}

interface SendToCloudState {
  /** Whether the "Send to a cloud agent" dialog is open. */
  open: boolean;
  /** What the task starts from, or `null` for a task with no channel and no messages. */
  subject: SendToCloudSubject | null;
}

/** The "Send to a cloud agent" dialog, in memory only. */
export const useSendToCloudStore = create<SendToCloudState>(() => ({
  open: false,
  subject: null,
}));

/**
 * Opens the dialog for `subject`; `null` starts a task with no channel, so nothing is quoted,
 * posted or remembered for a channel.
 */
export function openSendToCloud(subject: SendToCloudSubject | null): void {
  useSendToCloudStore.setState({ open: true, subject });
}

/** Closes the dialog. */
export function closeSendToCloud(): void {
  useSendToCloudStore.setState({ open: false, subject: null });
}

// The dialog belongs to the account signed in.
onVaultLock(closeSendToCloud);
