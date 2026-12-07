import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { PlanLimits as Limits } from "../../acp/acpClient";
import { AgentSession, type AgentSessionSnapshot } from "../../acp/agentSession";
import { useAgentSessionDisplayStore } from "../../state/useAgentSessionDisplayStore";
import { PlanLimits } from "./PlanLimits";

function snapshotWith(planLimits: Limits | null): AgentSessionSnapshot {
  return { ...new AgentSession().getSnapshot(), planLimits };
}

const LATER = Date.now() + 3 * 24 * 3600 * 1000;

describe("PlanLimits", () => {
  beforeEach(() => {
    useAgentSessionDisplayStore.setState({ showPlanLimits: true });
  });

  it("shows nothing without limits", () => {
    const { container, rerender } = render(
      <PlanLimits snapshot={snapshotWith(null)} agentName="Claude" />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<PlanLimits snapshot={snapshotWith({})} agentName="Claude" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the 5-hour window first, coloured by share", () => {
    render(
      <PlanLimits
        snapshot={snapshotWith({
          seven_day: { share: 0.03, resetsAt: LATER, reached: false },
          five_hour: { share: 0.85, resetsAt: null, reached: false },
        })}
        agentName="Claude"
      />,
    );
    const five = screen.getByText("5h 85%");
    const week = screen.getByText("Week 3%");
    expect(five).toHaveClass("text-rim-warm");
    expect(week).toHaveClass("text-rim-text-muted");
    expect(five.compareDocumentPosition(week) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText("Plan limits: 5-hour 85% used, weekly 3% used")).toBeTruthy();
  });

  it("turns red from 95% and says when a limit is reached", () => {
    render(
      <PlanLimits
        snapshot={snapshotWith({
          five_hour: { share: 0.96, resetsAt: null, reached: false },
          seven_day: { share: 1, resetsAt: null, reached: true },
        })}
        agentName="Claude"
      />,
    );
    expect(screen.getByText("5h 96%")).toHaveClass("text-rim-danger");
    expect(screen.getByText("Weekly limit reached")).toHaveClass("text-rim-danger");
    expect(
      screen.getByLabelText("Plan limits: 5-hour 96% used, weekly limit reached"),
    ).toBeTruthy();
  });

  it("lists each window with its reset in the tooltip", async () => {
    const user = userEvent.setup();
    render(
      <PlanLimits
        snapshot={snapshotWith({
          five_hour: { share: 0.12, resetsAt: Date.now() + 1000, reached: false },
          seven_day: { share: 0.03, resetsAt: LATER, reached: false },
        })}
        agentName="Claude"
      />,
    );
    await user.hover(screen.getByText("5h 12%"));
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent(/5-hour limit: 12% used · resets /);
    expect(tip).toHaveTextContent(/Weekly limit: 3% used · resets /);
    expect(tip).toHaveTextContent("Limits of your Claude plan, shared by all your sessions.");
  });

  it("omits the reset when none is known", async () => {
    const user = userEvent.setup();
    render(
      <PlanLimits
        snapshot={snapshotWith({ five_hour: { share: 0.002, resetsAt: null, reached: false } })}
        agentName="Claude"
      />,
    );
    await user.hover(screen.getByText("5h <1%"));
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("5-hour limit: <1% used");
    expect(tip).not.toHaveTextContent("resets");
  });

  it("is hidden when the setting is off", () => {
    useAgentSessionDisplayStore.setState({ showPlanLimits: false });
    const { container } = render(
      <PlanLimits
        snapshot={snapshotWith({ five_hour: { share: 0.1, resetsAt: null, reached: false } })}
        agentName="Claude"
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
