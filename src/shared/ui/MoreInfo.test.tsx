import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MoreInfo } from "./MoreInfo";

describe("MoreInfo", () => {
  it("is closed at first and shows its label", () => {
    render(<MoreInfo>The long part.</MoreInfo>);
    expect(screen.getByText("More about this")).toBeInTheDocument();
    expect(screen.getByText("The long part.").closest("details")).not.toHaveAttribute("open");
  });

  it("opens on a click of the label", async () => {
    render(<MoreInfo label="About tokens">The long part.</MoreInfo>);
    await userEvent.click(screen.getByText("About tokens"));
    expect(screen.getByText("The long part.").closest("details")).toHaveAttribute("open");
  });
});
