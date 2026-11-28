import { describe, it, expect } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

import { renderWithProviders as render } from "../../../../test/utils";
import { AgentMark } from "./AgentMark";

describe("AgentMark", () => {
  it("names the approving person in its label and its tooltip", async () => {
    render(<AgentMark name="Ada" />);
    const mark = screen.getByRole("img", { name: "Sent by an agent, approved by Ada." });
    expect(mark).toHaveAttribute("tabindex", "0");

    fireEvent.focus(mark);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Sent by an agent, approved by Ada.",
    );
  });
});
