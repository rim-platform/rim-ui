import { describe, expect, it } from "vitest";

import { useAgentSessionDisplayStore } from "./useAgentSessionDisplayStore";

describe("useAgentSessionDisplayStore", () => {
  it("falls back to the defaults for stored values that are missing or not booleans", () => {
    const { merge } = useAgentSessionDisplayStore.persist.getOptions();
    const current = useAgentSessionDisplayStore.getInitialState();
    expect(
      merge?.({ showListContext: "no", showCost: 1, showPlanLimits: "x" }, current),
    ).toMatchObject({
      showListContext: true,
      showCost: false,
      showPlanLimits: true,
    });
    expect(merge?.(undefined, current)).toMatchObject({ showListContext: true, showCost: false });
    expect(
      merge?.({ showListContext: false, showCost: true, showPlanLimits: false }, current),
    ).toMatchObject({
      showListContext: false,
      showCost: true,
      showPlanLimits: false,
    });
  });
});
