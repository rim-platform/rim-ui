/**
 * Read receipts in direct conversations: the person's one choice, kept by their own server, and
 * how far each member of a conversation has read, kept by the conversation's host. Each document
 * goes only to a server that lists `read_receipts`.
 */

import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { gql } from "graphql-request";

import { graphqlClient } from "../../../core/graphql/client";
import type {
  DirectReadReceipt,
  MyDmSettings,
  SendReadReceiptInput,
} from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { isAfter } from "../../../shared/utils/timestamps";
import { hostOf } from "../../relay/state/useRelayStore";
import {
  READ_RECEIPTS,
  serverHasCapability,
  spaceHasCapability,
} from "../../updater/api/serverCapabilities";

const MY_READ_RECEIPTS_QUERY = gql`
  query MyReadReceipts {
    myDmSettings {
      readReceipts
    }
  }
`;

const SET_MY_READ_RECEIPTS_MUTATION = gql`
  mutation SetMyReadReceipts($on: Boolean!) {
    setMyReadReceipts(on: $on) {
      readReceipts
    }
  }
`;

const DIRECT_READ_RECEIPT_QUERY = gql`
  query DirectReadReceipt($workspaceId: ID!, $conversationId: ID!) {
    directReadReceipt(workspaceId: $workspaceId, conversationId: $conversationId) {
      peerReadUpTo
      myReadUpTo
    }
  }
`;

const SEND_READ_RECEIPT_MUTATION = gql`
  mutation SendReadReceipt($input: SendReadReceiptInput!) {
    sendReadReceipt(input: $input)
  }
`;

/**
 * The person's choice: `unanswered` until they chose, `unsupported` when their server does not
 * keep one.
 */
export type ReadReceiptsChoice = "unsupported" | "unanswered" | "on" | "off";

function choiceFrom(settings: Pick<MyDmSettings, "readReceipts">): ReadReceiptsChoice {
  if (settings.readReceipts === true) return "on";
  return settings.readReceipts === false ? "off" : "unanswered";
}

async function fetchMyReadReceipts(): Promise<ReadReceiptsChoice> {
  if (!(await serverHasCapability(READ_RECEIPTS))) return "unsupported";
  const res = await graphqlClient.request<{ myDmSettings: Pick<MyDmSettings, "readReceipts"> }>(
    MY_READ_RECEIPTS_QUERY,
  );
  return choiceFrom(res.myDmSettings);
}

/** The person's choice, read from their own server: a minute fresh. */
export const myReadReceiptsQuery = queryOptions({
  queryKey: queryKeys.myReadReceipts,
  staleTime: 60_000,
  queryFn: fetchMyReadReceipts,
});

/** The person's choice, read again when the window regains focus: another device may change it. */
export function useMyReadReceipts() {
  return useQuery({ ...myReadReceiptsQuery, refetchOnWindowFocus: true });
}

/** Saves the person's choice on their own server. */
export function useSetMyReadReceipts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      const res = await graphqlClient.request<{
        setMyReadReceipts: Pick<MyDmSettings, "readReceipts">;
      }>(SET_MY_READ_RECEIPTS_MUTATION, { on });
      return choiceFrom(res.setMyReadReceipts);
    },
    onSuccess: async (choice) => {
      // A read under way may answer from before the change.
      await qc.cancelQueries({ queryKey: queryKeys.myReadReceipts });
      qc.setQueryData<ReadReceiptsChoice>(queryKeys.myReadReceipts, choice);
    },
  });
}

/** Both members' receipts in a direct conversation. */
export type DirectReadReceiptView = Pick<DirectReadReceipt, "peerReadUpTo" | "myReadUpTo">;

/** How often the receipts of a conversation on another server are read again. */
const REMOTE_RECEIPT_POLL_MS = 60_000;

/**
 * Both members' receipts in a direct conversation; `null` when its host has none. They are read
 * again on opening, on focus and on reconnect. A conversation on another server is also polled,
 * since an event missed between this server and that host leaves no gap to notice.
 *
 * @param direct - Whether the conversation is a direct one; nothing is asked otherwise.
 */
export function useDirectReadReceipt(
  workspaceId: string | null | undefined,
  conversationId: string | null | undefined,
  direct: boolean,
) {
  return useQuery({
    queryKey: queryKeys.directReadReceipt(workspaceId ?? undefined, conversationId ?? undefined),
    enabled: Boolean(workspaceId && conversationId) && direct,
    refetchOnWindowFocus: true,
    refetchInterval: () => (hostOf(workspaceId) ? REMOTE_RECEIPT_POLL_MS : false),
    queryFn: async (): Promise<DirectReadReceiptView | null> => {
      if (!(await spaceHasCapability(workspaceId!, READ_RECEIPTS))) return null;
      const res = await graphqlClient.request<{ directReadReceipt: DirectReadReceiptView }>(
        DIRECT_READ_RECEIPT_QUERY,
        { workspaceId, conversationId },
      );
      return res.directReadReceipt;
    },
  });
}

/** Tells the conversation's host that the person has read up to `input.readUpTo`. */
export async function sendReadReceipt(input: SendReadReceiptInput): Promise<void> {
  await graphqlClient.request<{ sendReadReceipt: boolean }>(SEND_READ_RECEIPT_MUTATION, { input });
}

/** Whose receipt of a direct conversation: the other member's or the person's own. */
export type ReceiptSide = keyof DirectReadReceiptView;

/**
 * Moves one side of a conversation's cached receipts forward to `at`. An earlier time, one that
 * cannot be read, or a conversation with no cached receipts changes nothing.
 */
export function advanceReceipt(
  qc: QueryClient,
  workspaceId: string,
  conversationId: string,
  side: ReceiptSide,
  at: string,
): void {
  if (Number.isNaN(Date.parse(at))) return;
  const queryKey = queryKeys.directReadReceipt(workspaceId, conversationId);
  const receipt = qc.getQueryData<DirectReadReceiptView | null>(queryKey);
  if (!receipt) return;
  const current = receipt[side];
  if (current && !isAfter(at, current)) return;
  qc.setQueryData<DirectReadReceiptView>(queryKey, { ...receipt, [side]: at });
}
