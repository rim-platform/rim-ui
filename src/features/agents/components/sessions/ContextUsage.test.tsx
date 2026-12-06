import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AgentSession, type AgentSessionSnapshot } from "../../acp/agentSession";
import { useAgentSessionDisplayStore } from "../../state/useAgentSessionDisplayStore";
import { contextShare, formatCost, formatShare, formatTokens } from "./contextUse";
import { ContextUsage } from "./ContextUsage";

function snapshotWith(changes: Partial<AgentSessionSnapshot>): AgentSessionSnapshot {
  return { ...new AgentSession().getSnapshot(), ...changes };
}

function withUsage(used: number, size: number): AgentSessionSnapshot {
  return snapshotWith({ usage: { used, size, cost: null }, usageReported: "yes" });
}

describe("the helpers", () => {
  it("computes the share, clamped, and none for a window without size", () => {
    expect(contextShare(50, 200)).toBe(0.25);
    expect(contextShare(300, 200)).toBe(1);
    expect(contextShare(0, 200)).toBe(0);
    expect(contextShare(5, 0)).toBeNull();
  });

  it("shows under a percent as <1% and rounds the rest", () => {
    expect(formatShare(0)).toBe("0%");
    expect(formatShare(0.004)).toBe("<1%");
    expect(formatShare(0.274)).toBe("27%");
    expect(formatShare(0.275)).toBe("28%");
    expect(formatShare(1)).toBe("100%");
  });

  it("writes token counts compactly", () => {
    expect(formatTokens(53000)).toBe("53K");
    expect(formatTokens(200000)).toBe("200K");
    expect(formatTokens(950)).toBe("950");
  });

  it("writes a cost as money for a currency code and as a unit otherwise", () => {
    expect(formatCost({ amount: 0.045, currency: "USD" })).toBe("$0.05");
    expect(formatCost({ amount: 12.3456, currency: "credits" })).toBe("12.35 credits");
    expect(formatCost({ amount: 12.3, currency: "credits" })).toBe("12.3 credits");
    expect(formatCost({ amount: 2, currency: "ZZZ" })).toMatch(/2/);
  });
});

describe("ContextUsage", () => {
  beforeEach(() => {
    useAgentSessionDisplayStore.setState({ showListContext: true, showCost: false });
  });

  it("shows the percentage and a meter with its values", () => {
    render(<ContextUsage snapshot={withUsage(54000, 200000)} agentName="Claude" />);
    expect(screen.getByText("27% context")).toBeInTheDocument();
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter).toHaveAttribute("aria-valuemin", "0");
    expect(meter).toHaveAttribute("aria-valuemax", "100");
    expect(meter).toHaveAttribute("aria-valuenow", "27");
    expect(meter).toHaveAttribute("aria-valuetext", "54K of 200K tokens");
  });

  it("colours the fill by how full the window is", () => {
    const fill = (used: number) => {
      const { container, unmount } = render(
        <ContextUsage snapshot={withUsage(used, 100)} agentName="Claude" />,
      );
      const className = screen.getByRole("meter").firstElementChild?.className ?? "";
      expect(container).toBeTruthy();
      unmount();
      return className;
    };
    expect(fill(50)).toContain("bg-rim-accent");
    expect(fill(85)).toContain("bg-rim-warm");
    expect(fill(97)).toContain("bg-rim-danger");
  });

  it("shows only tokens when the window has no size", () => {
    render(<ContextUsage snapshot={withUsage(53000, 0)} agentName="Claude" />);
    expect(screen.getByText("53K tokens")).toBeInTheDocument();
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("notes that the agent does not report, only after a turn ended without a report", () => {
    const { rerender, container } = render(
      <ContextUsage snapshot={snapshotWith({ usageReported: "unknown" })} agentName="Claude" />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<ContextUsage snapshot={snapshotWith({ usageReported: "no" })} agentName="Claude" />);
    expect(screen.getByText("Context not reported")).toBeInTheDocument();
  });

  it("adds the cost to the tooltip only when the cost setting is on", async () => {
    const snapshot = snapshotWith({
      usage: { used: 54000, size: 200000, cost: { amount: 0.045, currency: "USD" } },
      usageReported: "yes",
    });
    const user = userEvent.setup();
    const { unmount } = render(<ContextUsage snapshot={snapshot} agentName="Claude" />);
    await user.hover(screen.getByText("27% context"));
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("54K of 200K tokens");
    expect(tip).not.toHaveTextContent("so far");
    unmount();

    useAgentSessionDisplayStore.setState({ showCost: true });
    render(<ContextUsage snapshot={snapshot} agentName="Claude" />);
    await user.hover(screen.getByText("27% context"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "$0.05 so far, as the agent reports it",
    );
  });

  it("explains the note in its tooltip", async () => {
    const user = userEvent.setup();
    render(<ContextUsage snapshot={snapshotWith({ usageReported: "no" })} agentName="Claude" />);
    await user.hover(screen.getByText("Context not reported"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Claude doesn't report how much of its context it has used.",
    );
  });
});
