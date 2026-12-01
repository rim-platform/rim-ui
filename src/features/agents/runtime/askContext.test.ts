import { describe, expect, it } from "vitest";

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import type { ContentBlock } from "../acp/acpClient";
import {
  ABOUT_A_CHANNEL,
  ABOUT_A_MESSAGE,
  askChipLabel,
  askContext,
  cannotAskAbout,
  NOT_FOR_DIRECT,
  NOT_FOR_ENCRYPTED,
  parseRimReference,
  replayedContextLabel,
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

describe("replayedContextLabel", () => {
  const text = (body: string): ContentBlock => ({ type: "text", text: body });
  const [channelLink, channelHint] = askContext(CHANNEL).blocks;
  const [messageLink, messageHint] = askContext(MESSAGE).blocks;

  it("takes the chip from a RIM link's name", () => {
    expect(replayedContextLabel(channelLink)).toBe("About: #incidents in Acme");
    expect(replayedContextLabel(messageLink)).toBe("About: Message in #incidents");
  });

  it("gives a generic chip for a RIM link without a name", () => {
    const unnamed = (link: ContentBlock): ContentBlock =>
      link.type === "resource_link" ? { ...link, name: " \n " } : link;
    expect(replayedContextLabel(unnamed(channelLink))).toBe(ABOUT_A_CHANNEL);
    expect(replayedContextLabel(unnamed(messageLink))).toBe(ABOUT_A_MESSAGE);
  });

  it("recognises the link replayed as text on its own", () => {
    expect(replayedContextLabel(text(rimReference(CHANNEL)))).toBe(ABOUT_A_CHANNEL);
    expect(replayedContextLabel(text(` ${rimReference(MESSAGE)}\n`))).toBe(ABOUT_A_MESSAGE);
    const encoded = rimReference({ ...MESSAGE, messageId: "a/b c" });
    expect(replayedContextLabel(text(encoded))).toBe(ABOUT_A_MESSAGE);
  });

  it("recognises the hint, whole", () => {
    expect(replayedContextLabel(channelHint)).toBe(ABOUT_A_CHANNEL);
    expect(replayedContextLabel(messageHint)).toBe(ABOUT_A_MESSAGE);
    const uuids = askContext({
      ...MESSAGE,
      workspaceId: "01a232f3-e254-7007-9903-8cbfb36d414d",
      conversationId: "01a232f4-1631-7263-93a9-501ef0f87aad",
      messageId: "01a232f4-2222-7263-93a9-501ef0f87aad",
    }).blocks[1];
    expect(replayedContextLabel(uuids)).toBe(ABOUT_A_MESSAGE);
    const hint = channelHint.type === "text" ? channelHint.text : "";
    expect(replayedContextLabel(text(`\n${hint}  `))).toBe(ABOUT_A_CHANNEL);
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
      expect(replayedContextLabel(text(body))).toBeNull();
    }
  });

  it("shows any other link or block", () => {
    expect(
      replayedContextLabel({
        type: "resource_link",
        uri: "https://example.com/rim://workspace/ws-1/conversation/conv-1",
        name: "#incidents in Acme",
        title: null,
        mimeType: null,
      }),
    ).toBeNull();
    expect(
      replayedContextLabel({
        type: "resource",
        uri: rimReference(CHANNEL),
        mimeType: null,
        text: null,
      }),
    ).toBeNull();
    expect(replayedContextLabel({ type: "image", mimeType: "image/png", uri: null })).toBeNull();
    expect(replayedContextLabel({ type: "unknown" })).toBeNull();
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
