import { describe, expect, it } from "vitest";

import {
  withEncryptionNotices,
  type E2eeNotice,
  type TimelineMessage,
} from "../../e2ee/utils/timeline";
import { e2ee, encryptionNotice, ENCRYPTION, message } from "../__fixtures__/messages";
import { receiptTarget } from "./receiptTarget";

const older = message(0);
const newest = message(5);
const image = { text: "", hasAttachments: true };

/** The id of the target of `items`, with nothing uncovered unless `revealed` says so. */
function targetOf(items: TimelineMessage[], revealed: string[] = [], viewer?: string) {
  return receiptTarget(items, viewer ?? "me", new Set(revealed))?.id ?? null;
}

describe("receiptTarget", () => {
  it.each<[string, TimelineMessage]>([
    ["plain text", newest],
    ["a decrypted message", message(5, e2ee("decrypted"))],
    [
      "a decrypted message with its envelope",
      message(5, { ...e2ee("decrypted"), encryption: ENCRYPTION }),
    ],
    ["only an image", message(5, image)],
    [
      "only an image, decrypted",
      message(5, { ...image, ...e2ee("decrypted"), encryption: ENCRYPTION }),
    ],
    ["a message whose flag was removed", message(5, { flagged: false })],
  ])("is the newest message of the other person: %s", (_name, item) => {
    expect(targetOf([older, item])).toBe("m-5");
  });

  it.each<[string, TimelineMessage]>([
    ["the viewer's own message", message(6, { authorId: "me" })],
    ["a deleted message", message(6, { isDeleted: true, ...e2ee("undecryptable") })],
    [
      "a membership line",
      message(6, {
        membershipNotice: { kind: "removed", removal: {} as never },
      }),
    ],
    ...(
      [
        { kind: "encryptedFrom" },
        { kind: "reset", incarnation: 2, principalId: null, deviceId: null },
        { kind: "member", change: "added", principalId: "rimp1_bob" },
        { kind: "member", change: "removed", principalId: "rimp1_bob" },
      ] satisfies E2eeNotice[]
    ).map((notice): [string, TimelineMessage] => [
      `the ${notice.kind} line`,
      encryptionNotice(6, notice),
    ]),
  ])("passes over %s", (_name, item) => {
    expect(targetOf([older, newest, item])).toBe("m-5");
  });

  const hidden: [string, TimelineMessage][] = [
    ["the line for unreadable messages", encryptionNotice(6, { kind: "earlier", count: 2 })],
    ["an undecryptable message", message(6, e2ee("undecryptable"))],
    ["an encrypted message this app has not decrypted", message(6, { encryption: ENCRYPTION })],
    ["a message that could not be verified", message(6, e2ee("invalid"))],
    ["a covered message", message(6, { flagged: true })],
    [
      "a message whose sender is not matched yet",
      message(6, { ...e2ee("decrypted"), authorId: "rimp1_bob" }),
    ],
  ];

  it.each(hidden)("is none for %s, whatever is older", (_name, item) => {
    expect(targetOf([older, newest, item])).toBeNull();
    expect(targetOf([older, newest, item, message(7, { authorId: "me" })])).toBeNull();
  });

  it.each(hidden)("is a later readable message after %s", (_name, item) => {
    expect(targetOf([older, item, message(8)])).toBe("m-8");
  });

  it("is none in an encrypted timeline that ends in unreadable messages", () => {
    const encrypted = (items: TimelineMessage[]) =>
      withEncryptionNotices(items, {
        encryptedAt: "2026-12-29T00:00:00Z",
        resets: [],
        userOfPrincipal: () => "bob",
      });
    const readable = message(1, e2ee("decrypted"));
    expect(targetOf(encrypted([readable]))).toBe("m-1");
    expect(targetOf(encrypted([readable, message(2, e2ee("undecryptable"))]))).toBeNull();
  });

  it("is a covered message once it is uncovered, and only that one", () => {
    const covered = message(6, { flagged: true });
    expect(targetOf([older, covered], ["m-6"])).toBe("m-6");
    expect(targetOf([older, covered], ["m-0"])).toBeNull();
  });

  it("is none without the viewer, without items, or when all are the viewer's", () => {
    expect(receiptTarget([newest], undefined, new Set())).toBeNull();
    expect(targetOf([])).toBeNull();
    expect(targetOf([newest], [], "bob")).toBeNull();
  });
});
