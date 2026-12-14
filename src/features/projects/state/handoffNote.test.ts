import { describe, expect, it } from "vitest";

import {
  isEmptyNote,
  isWrapUpPrompt,
  NOTE_FIELD_LENGTH,
  noteFieldsShown,
  noteHeadline,
  parseHandoffDraft,
  WRAP_UP_PROMPT,
} from "./handoffNote";

describe("parseHandoffDraft", () => {
  it("reads plain labels", () => {
    expect(
      parseHandoffDraft("Done: Fixed the race.\nOpen: #384 still fails.\nNext: Reproduce it."),
    ).toEqual({ done: "Fixed the race.", open: "#384 still fails.", next: "Reproduce it." });
  });

  it("reads bold labels, inside and outside the colon, in any case", () => {
    expect(
      parseHandoffDraft("**Done:** Fixed it.\n**OPEN**: Flaky test.\n__next:__ Ship it."),
    ).toEqual({ done: "Fixed it.", open: "Flaky test.", next: "Ship it." });
    expect(parseHandoffDraft("**Done: Fixed it.**")).toEqual({
      done: "Fixed it.",
      open: "",
      next: "",
    });
  });

  it("reads headings and bold lines alone, the text running to the next label", () => {
    const text = [
      "## Done",
      "Fixed the race.",
      "Added a test.",
      "",
      "### Open:",
      "#384",
      "**Next**",
      "- Reproduce it",
      "- Ask Alice",
    ].join("\n");
    expect(parseHandoffDraft(text)).toEqual({
      done: "Fixed the race.\nAdded a test.",
      open: "#384",
      next: "- Reproduce it\n- Ask Alice",
    });
  });

  it("reads labels after bullets", () => {
    expect(parseHandoffDraft("- Done: A\n* **Open:** B\n+ Next: C")).toEqual({
      done: "A",
      open: "B",
      next: "C",
    });
  });

  it("leaves missing fields empty and takes labels in any order", () => {
    expect(parseHandoffDraft("Next: C\nDone: A")).toEqual({ done: "A", open: "", next: "C" });
    expect(parseHandoffDraft("Here is the note.\nOpen:\nNext: C")).toEqual({
      done: "",
      open: "",
      next: "C",
    });
  });

  it("does not take a word that only starts like a label", () => {
    expect(parseHandoffDraft("Done with it\nOpened the file\nNext steps: none")).toEqual({
      done: "Done with it\nOpened the file\nNext steps: none",
      open: "",
      next: "",
    });
  });

  it("adds to a field given twice", () => {
    expect(parseHandoffDraft("Done: A\nDone: B").done).toBe("A\n\nB");
  });

  it("puts an answer without labels whole in Done, and an empty one nowhere", () => {
    expect(parseHandoffDraft("  The note is ready.\n\nI kept #384 open.  ")).toEqual({
      done: "The note is ready.\n\nI kept #384 open.",
      open: "",
      next: "",
    });
    expect(parseHandoffDraft("")).toEqual({ done: "", open: "", next: "" });
    expect(parseHandoffDraft(" \n ")).toEqual({ done: "", open: "", next: "" });
  });

  it("cuts each field to its length", () => {
    const long = "x".repeat(NOTE_FIELD_LENGTH + 10);
    const draft = parseHandoffDraft(`Done: ${long}\nNext: ${long}`);
    expect(draft.done).toHaveLength(NOTE_FIELD_LENGTH);
    expect(draft.next).toHaveLength(NOTE_FIELD_LENGTH);
    expect(parseHandoffDraft(long).done).toHaveLength(NOTE_FIELD_LENGTH);
  });
});

describe("noteHeadline", () => {
  it("takes Next, else Open, else Done", () => {
    expect(noteHeadline({ done: "A", open: "B", next: "C" })).toEqual({ label: "Next", text: "C" });
    expect(noteHeadline({ done: "A", open: "B", next: " " })).toEqual({ label: "Open", text: "B" });
    expect(noteHeadline({ done: "A", open: "", next: "" })).toEqual({ label: "Done", text: "A" });
    expect(noteHeadline({ done: "", open: "", next: "" })).toBeNull();
  });
});

describe("isEmptyNote and noteFieldsShown", () => {
  it("sees a note of whitespace as empty", () => {
    expect(isEmptyNote({ done: " ", open: "\n", next: "" })).toBe(true);
    expect(isEmptyNote({ done: "", open: "", next: "C" })).toBe(false);
  });

  it("shows only the fields with text, in order", () => {
    expect(noteFieldsShown({ done: "A", open: " ", next: "C" })).toEqual([
      { key: "done", label: "Done", text: "A" },
      { key: "next", label: "Next", text: "C" },
    ]);
  });
});

describe("isWrapUpPrompt", () => {
  it("takes the request unchanged, with whitespace around it", () => {
    expect(isWrapUpPrompt(` ${WRAP_UP_PROMPT}\n`)).toBe(true);
    expect(isWrapUpPrompt(`${WRAP_UP_PROMPT} Thanks.`)).toBe(false);
  });
});
