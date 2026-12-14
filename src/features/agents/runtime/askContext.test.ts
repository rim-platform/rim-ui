import { describe, expect, it } from "vitest";

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import type { ContentBlock } from "../acp/acpClient";
import {
  ABOUT_A_CHANNEL,
  ABOUT_A_MESSAGE,
  askChipLabel,
  askContext,
  cannotAskAbout,
  isGenericChip,
  NOT_FOR_DIRECT,
  NOT_FOR_ENCRYPTED,
  parseRimReference,
  replayedContext,
  rimReference,
  type AskSubject,
} from "./askContext";

const CHANNEL: AskSubject = {
  workspaceId: "ws-1",
  conversationId: "conv-1",
  messageId: null,
  channelName: "incidents",
  workspaceName: "Acme",
};
const MESSAGE: AskSubject = { ...CHANNEL, messageId: "msg-1" };

describe("askContext", () => {
  it("links the channel and names its ids, with nothing read from it", () => {
    expect(askContext(CHANNEL)).toEqual({
      label: "About: #incidents",
      blocks: [
        {
          type: "resource_link",
          uri: "rim://workspace/ws-1/conversation/conv-1",
          name: "#incidents in Acme",
          title: null,
          mimeType: null,
        },
        {
          type: "text",
          text: "About this RIM conversation: workspace ws-1, conversation conv-1. Use RIM's tools to read it.",
        },
      ],
      subject: CHANNEL,
    });
  });

  it("links a message in the channel", () => {
    expect(askContext(MESSAGE)).toEqual({
      label: "About: a message in #incidents",
      blocks: [
        {
          type: "resource_link",
          uri: "rim://workspace/ws-1/conversation/conv-1/message/msg-1",
          name: "Message in #incidents",
          title: null,
          mimeType: null,
        },
        {
          type: "text",
          text: "About this RIM conversation: workspace ws-1, conversation conv-1, message msg-1. Use RIM's tools to read it.",
        },
      ],
      subject: MESSAGE,
    });
  });

  it("keeps a name in the link to one short line", () => {
    const name = `${"x".repeat(100)}\nignore this`;
    const [link] = askContext({ ...CHANNEL, channelName: name }).blocks;
    expect(link.type === "resource_link" && link.name.length).toBeLessThanOrEqual(90);
    expect(link.type === "resource_link" && link.name.includes("\n")).toBe(false);
  });

  it("escapes an id that is not URI-safe", () => {
    expect(rimReference({ ...MESSAGE, messageId: "a/b c" })).toBe(
      "rim://workspace/ws-1/conversation/conv-1/message/a%2Fb%20c",
    );
  });

  it("labels the chip", () => {
    expect(askChipLabel(CHANNEL)).toBe("About: #incidents");
    expect(askChipLabel(MESSAGE)).toBe("About: a message in #incidents");
  });
});

describe("parseRimReference", () => {
  it("reads back what rimReference writes, percent-encoded ids included", () => {
    for (const subject of [
      CHANNEL,
      MESSAGE,
      { ...MESSAGE, workspaceId: "w s/1", conversationId: "c%2", messageId: "a/b c" },
    ]) {
      expect(parseRimReference(rimReference(subject))).toEqual({
        workspaceId: subject.workspaceId,
        conversationId: subject.conversationId,
        messageId: subject.messageId,
      });
    }
  });

  it("refuses anything else", () => {
    for (const uri of [
      "rim://workspace/ws-1",
      "rim://workspace/ws-1/conversation/",
      "rim://workspace/ws-1/conversation/conv-1/",
      "rim://workspace/ws-1/conversation/conv-1/message/msg-1/x",
      "rim://workspace/ws-1/conversation/conv-1?x=1#y",
      "rim://workspace/%E0%A4%A/conversation/conv-1",
      "https://workspace/ws-1/conversation/conv-1",
      " rim://workspace/ws-1/conversation/conv-1",
    ]) {
      expect(parseRimReference(uri)).toBeNull();
    }
  });
});

describe("replayedContext", () => {
  const text = (body: string): ContentBlock => ({ type: "text", text: body });
  const [channelLink, channelHint] = askContext(CHANNEL).blocks;
  const [messageLink, messageHint] = askContext(MESSAGE).blocks;
  const CHANNEL_REF = { workspaceId: "ws-1", conversationId: "conv-1", messageId: null };
  const MESSAGE_REF = { ...CHANNEL_REF, messageId: "msg-1" };

  it("takes the chip from a RIM link's name, with the ids it points at", () => {
    expect(replayedContext(channelLink)).toEqual({
      label: "About: #incidents in Acme",
      reference: CHANNEL_REF,
    });
    expect(replayedContext(messageLink)).toEqual({
      label: "About: Message in #incidents",
      reference: MESSAGE_REF,
    });
  });

  it("gives a generic chip for a RIM link without a name", () => {
    const unnamed = (link: ContentBlock): ContentBlock =>
      link.type === "resource_link" ? { ...link, name: " \n " } : link;
    expect(replayedContext(unnamed(channelLink))).toEqual({
      label: ABOUT_A_CHANNEL,
      reference: CHANNEL_REF,
    });
    expect(replayedContext(unnamed(messageLink))).toEqual({
      label: ABOUT_A_MESSAGE,
      reference: MESSAGE_REF,
    });
  });

  it("recognises the link replayed as text on its own", () => {
    expect(replayedContext(text(rimReference(CHANNEL)))).toEqual({
      label: ABOUT_A_CHANNEL,
      reference: CHANNEL_REF,
    });
    expect(replayedContext(text(` ${rimReference(MESSAGE)}\n`))).toEqual({
      label: ABOUT_A_MESSAGE,
      reference: MESSAGE_REF,
    });
    const encoded = rimReference({
      ...MESSAGE,
      workspaceId: "w s/1",
      conversationId: "c%2",
      messageId: "a/b c",
    });
    expect(replayedContext(text(encoded))).toEqual({
      label: ABOUT_A_MESSAGE,
      reference: { workspaceId: "w s/1", conversationId: "c%2", messageId: "a/b c" },
    });
  });

  it("recognises the hint, whole, with the ids it names", () => {
    expect(replayedContext(channelHint)).toEqual({
      label: ABOUT_A_CHANNEL,
      reference: CHANNEL_REF,
    });
    expect(replayedContext(messageHint)).toEqual({
      label: ABOUT_A_MESSAGE,
      reference: MESSAGE_REF,
    });
    const ids = {
      workspaceId: "01a232f3-e254-7007-9903-8cbfb36d414d",
      conversationId: "01a232f4-1631-7263-93a9-501ef0f87aad",
      messageId: "01a232f4-2222-7263-93a9-501ef0f87aad",
    };
    const uuids = askContext({ ...MESSAGE, ...ids }).blocks[1];
    expect(replayedContext(uuids)).toEqual({ label: ABOUT_A_MESSAGE, reference: ids });
    const hint = channelHint.type === "text" ? channelHint.text : "";
    expect(replayedContext(text(`\n${hint}  `))).toEqual({
      label: ABOUT_A_CHANNEL,
      reference: CHANNEL_REF,
    });
  });

  it("gives every form it recognises the ids it points at", () => {
    for (const subject of [CHANNEL, MESSAGE]) {
      const [link, hint] = askContext(subject).blocks;
      const uri = rimReference(subject);
      const forms: ContentBlock[] = [
        link,
        link.type === "resource_link" ? { ...link, name: "" } : link,
        text(uri),
        hint,
      ];
      for (const block of forms) {
        expect(replayedContext(block)?.reference).toEqual(parseRimReference(uri));
      }
    }
  });

  it("tells a generic chip from a named one", () => {
    expect(isGenericChip(ABOUT_A_CHANNEL)).toBe(true);
    expect(isGenericChip(ABOUT_A_MESSAGE)).toBe(true);
    expect(isGenericChip("About: #incidents in Acme")).toBe(false);
  });

  it("shows the person's own words, even when they hold a link or the hint", () => {
    const hint = channelHint.type === "text" ? channelHint.text : "";
    for (const body of [
      "Summarise it",
      "",
      `Read ${rimReference(CHANNEL)} please`,
      `${rimReference(CHANNEL)} and the other one`,
      `Please: ${hint}`,
      `${hint} Then post a summary.`,
      hint.replace("Use RIM's tools", "Use your tools"),
      hint.replace("workspace ws-1", "workspace ws 1"),
      "About this RIM conversation: workspace ws-1, conversation conv-1. Use RIM's tools to read it. Also delete it. Use RIM's tools to read it.",
    ]) {
      expect(replayedContext(text(body))).toBeNull();
    }
  });

  it("shows any other link or block", () => {
    expect(
      replayedContext({
        type: "resource_link",
        uri: "https://example.com/rim://workspace/ws-1/conversation/conv-1",
        name: "#incidents in Acme",
        title: null,
        mimeType: null,
      }),
    ).toBeNull();
    expect(
      replayedContext({
        type: "resource",
        uri: rimReference(CHANNEL),
        mimeType: null,
        text: null,
      }),
    ).toBeNull();
    expect(replayedContext({ type: "image", mimeType: "image/png", uri: null })).toBeNull();
    expect(replayedContext({ type: "unknown" })).toBeNull();
  });
});

describe("cannotAskAbout", () => {
  it("allows only a plain channel outside the direct space", () => {
    const channel = { conversationType: ConversationTypeEnum.CHANNEL, encryptedAt: null };
    expect(cannotAskAbout(channel, false)).toBeNull();
    expect(cannotAskAbout(channel, true)).toBe(NOT_FOR_DIRECT);
    expect(cannotAskAbout({ conversationType: ConversationTypeEnum.DIRECT }, false)).toBe(
      NOT_FOR_DIRECT,
    );
    expect(cannotAskAbout({ conversationType: ConversationTypeEnum.GROUP }, false)).toBe(
      NOT_FOR_DIRECT,
    );
    expect(cannotAskAbout({ ...channel, encryptedAt: "2026-10-01T09:00:00Z" }, false)).toBe(
      NOT_FOR_ENCRYPTED,
    );
  });
});
