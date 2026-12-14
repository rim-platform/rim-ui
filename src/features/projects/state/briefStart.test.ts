import { describe, expect, it } from "vitest";

import { briefStart } from "./briefStart";

describe("briefStart", () => {
  it("takes the first non-empty line without markdown marks", () => {
    expect(briefStart("\n\n## **Start with #384.** It is `open`\nSecond line")).toBe(
      "Start with #384. It is open",
    );
  });

  it("keeps link text and drops link targets", () => {
    expect(briefStart("See [the thread](rim://m/1) and ![logo](x.png) _now_")).toBe(
      "See the thread and logo now",
    );
  });

  it("keeps underscores inside words", () => {
    expect(briefStart("- the snake_case name")).toBe("the snake_case name");
  });

  it("is empty for a blank brief", () => {
    expect(briefStart("  \n ")).toBe("");
  });
});
