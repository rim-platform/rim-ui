import { useMutation } from "@tanstack/react-query";
import { gql } from "graphql-request";

import { graphqlClient } from "../../../core/graphql/client";
import { authHeaders } from "../../../core/graphql/csrf";
import { getApiOrigin } from "../../../core/graphql/config";
import { serverFetch } from "../../../core/graphql/serverFetch";
import { featureDisabledFromResponse } from "../../../core/serverFeatures";
import { ATTACHMENT_FIELDS } from "../../../graphql/fragments/message";
import { hostOf } from "../../relay/state/useRelayStore";
import { asResponse, remoteFetch } from "../../relay/transport/remoteFetch";

const CREATE_ATTACHMENT_MUTATION = gql`
  mutation CreateAttachment($input: CreateAttachmentInput!) {
    createAttachment(input: $input) {
      attachmentId
      uploadToken
      expiresAt
      maxSizeBytes
    }
  }
`;

const FINALIZE_ATTACHMENT_MUTATION = gql`
  mutation FinalizeAttachment($input: FinalizeAttachmentInput!) {
    finalizeAttachment(input: $input) {
      ...AttachmentFields
    }
  }
  ${ATTACHMENT_FIELDS}
`;

export interface UploadTicket {
  attachmentId: string;
  uploadToken: string;
  expiresAt: string | null;
  maxSizeBytes: number | null;
}

interface CreateAttachmentVars {
  serverId: string;
  conversationId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  messageId?: string;
}

/** Ask for an upload ticket. `blobSha256` is required in an encrypted conversation. */
export function createAttachment(vars: CreateAttachmentVars & { blobSha256?: string }) {
  return graphqlClient.request<{ createAttachment: UploadTicket }>(CREATE_ATTACHMENT_MUTATION, {
    input: {
      serverId: vars.serverId,
      conversationId: vars.conversationId,
      filename: vars.filename,
      contentType: vars.contentType,
      sizeBytes: vars.sizeBytes,
      messageId: vars.messageId,
      ...(vars.blobSha256 ? { blobSha256: vars.blobSha256 } : {}),
    },
  });
}

export function useCreateAttachmentMutation() {
  return useMutation({ mutationFn: (vars: CreateAttachmentVars) => createAttachment(vars) });
}

interface FinalizeAttachmentVars {
  attachmentId: string;
  serverId: string;
}

export function finalizeAttachment(vars: FinalizeAttachmentVars) {
  return graphqlClient.request(FINALIZE_ATTACHMENT_MUTATION, {
    input: {
      attachmentId: vars.attachmentId,
      serverId: vars.serverId,
    },
  });
}

export function useFinalizeAttachmentMutation() {
  return useMutation({ mutationFn: (vars: FinalizeAttachmentVars) => finalizeAttachment(vars) });
}

const DELETE_ATTACHMENT_MUTATION = gql`
  mutation DeleteAttachment($input: DeleteAttachmentInput!) {
    deleteAttachment(input: $input)
  }
`;

interface DeleteAttachmentVars {
  attachmentId: string;
  serverId: string;
}

export function useDeleteAttachmentMutation() {
  return useMutation({
    mutationFn: (vars: DeleteAttachmentVars) =>
      graphqlClient.request<{ deleteAttachment: boolean }>(DELETE_ATTACHMENT_MUTATION, {
        input: {
          attachmentId: vars.attachmentId,
          serverId: vars.serverId,
        },
      }),
  });
}

/**
 * Upload a file to the REST endpoint using the upload token from createAttachment. A file for
 * a space on another server goes through the relay to its host, as exact multipart bytes the
 * device request hashes. A server with attachments switched off refuses it with a
 * `FeatureDisabledError`.
 */
export async function uploadFileRest(
  file: File,
  uploadToken: string,
  attachmentId: string,
  workspaceId: string,
): Promise<void> {
  const uploadUrl = getApiOrigin() + "/api/files/upload";

  const formData = new FormData();
  formData.append("file", file, file.name);
  formData.append("upload_token", uploadToken);
  formData.append("attachment_id", attachmentId);

  const host = hostOf(workspaceId);
  if (host) {
    const encoded = new Request(uploadUrl, { method: "POST", body: formData });
    const res = await remoteFetch(host, "/api/files/upload", {
      method: "POST",
      body: new Uint8Array(await encoded.arrayBuffer()),
      contentType: encoded.headers.get("Content-Type") ?? undefined,
    });
    if (res.status < 200 || res.status >= 300) {
      throw (
        (await featureDisabledFromResponse(asResponse(res))) ??
        new Error(`Upload failed: ${res.status}`)
      );
    }
    return;
  }

  const res = await serverFetch(uploadUrl, {
    method: "POST",
    body: formData,
    headers: authHeaders(),
  });

  if (!res.ok) {
    throw (
      (await featureDisabledFromResponse(res)) ??
      new Error(`Upload failed: ${res.status} ${res.statusText}`)
    );
  }
}
