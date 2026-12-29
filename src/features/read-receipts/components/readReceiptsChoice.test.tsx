import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { useToastStore } from "../../../shared/toast/useToastStore";
import { fakeServerInfo } from "../../../test/serverInfo";
import { callsTo, routeRequests } from "../../conversations/__fixtures__/conversations";
import { READ_RECEIPTS } from "../../updater/api/serverCapabilities";
import type { ReadReceiptsChoice } from "../api/readReceipts";
import { ReadReceiptsNotice } from "./ReadReceiptsNotice";
import { ReadReceiptsSetting } from "./ReadReceiptsSetting";

const NOTICE =
  "New: two blue ticks mean a message was read. People you message one to one will see them for you.";
const ROW = "Show when messages are read";

/** What the server does with a choice being saved. */
let save: (on: boolean) => unknown;

function show(ui: ReactElement, choice: ReadReceiptsChoice) {
  queryClient.setQueryData(queryKeys.myReadReceipts, choice);
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const saved = () => callsTo(requestMock, "mutation SetMyReadReceipts");
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  queryClient.clear();
  queryClient.setQueryData(
    queryKeys.serverInfo,
    fakeServerInfo({}, { capabilities: [READ_RECEIPTS] }),
  );
  useToastStore.setState({ toasts: [] });
  save = (on) => ({ setMyReadReceipts: { readReceipts: on } });
  requestMock.mockReset();
  routeRequests(requestMock, {
    "mutation SetMyReadReceipts": (vars) => save(vars.on as boolean),
  });
});

describe("ReadReceiptsNotice", () => {
  it.each<ReadReceiptsChoice>(["unsupported", "on", "off"])("is not there for %s", (choice) => {
    const { container } = show(<ReadReceiptsNotice />, choice);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["Got it", true, "on"],
    ["Turn off", false, "off"],
  ])("%s saves the choice and ends it", async (name, on, choice) => {
    const user = userEvent.setup();
    show(<ReadReceiptsNotice />, "unanswered");
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Turn off", "Got it"]);

    await user.click(button(name));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    expect(saved()).toEqual([{ on }]);
    expect(queryClient.getQueryData(queryKeys.myReadReceipts)).toBe(choice);
  });

  it("is answered from the keyboard", async () => {
    const user = userEvent.setup();
    show(<ReadReceiptsNotice />, "unanswered");
    await user.tab();
    expect(button("Turn off")).toHaveFocus();
    await user.tab();
    expect(button("Got it")).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(saved()).toEqual([{ on: true }]));
  });

  it("takes one answer: both buttons are disabled while it is saved", async () => {
    save = () => new Promise(() => {});
    const user = userEvent.setup();
    show(<ReadReceiptsNotice />, "unanswered");
    await user.click(button("Got it"));
    expect(button("Got it")).toBeDisabled();
    expect(button("Turn off")).toBeDisabled();
  });

  it("stays and says so when the answer could not be saved", async () => {
    save = () => {
      throw new Error("unreachable");
    };
    const user = userEvent.setup();
    show(<ReadReceiptsNotice />, "unanswered");
    await user.click(button("Got it"));
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(button("Got it")).toBeEnabled();
    expect(queryClient.getQueryData(queryKeys.myReadReceipts)).toBe("unanswered");
  });
});

describe("ReadReceiptsSetting", () => {
  it("is not there on a server without read receipts", () => {
    const { container } = show(<ReadReceiptsSetting />, "unsupported");
    expect(container).toBeEmptyDOMElement();
  });

  it("offers the two answers, and no switch, until one was given", async () => {
    const user = userEvent.setup();
    show(<ReadReceiptsSetting />, "unanswered");
    expect(screen.getByRole("heading", { name: "Read messages" })).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    await user.click(button("Turn off"));
    expect(await screen.findByRole("switch", { name: ROW })).not.toBeChecked();
    expect(saved()).toEqual([{ on: false }]);
  });

  it.each<[ReadReceiptsChoice, boolean]>([
    ["on", true],
    ["off", false],
  ])("shows %s as a switch that the keyboard turns", async (choice, checked) => {
    const user = userEvent.setup();
    show(<ReadReceiptsSetting />, choice);
    const toggle = screen.getByRole("switch", { name: ROW });
    expect(toggle.getAttribute("aria-checked")).toBe(String(checked));
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(" ");
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe(String(!checked)));
    expect(saved()).toEqual([{ on: !checked }]);
  });

  it("keeps the switch where it was when the change could not be saved", async () => {
    save = () => {
      throw new Error("unreachable");
    };
    const user = userEvent.setup();
    show(<ReadReceiptsSetting />, "on");
    await user.click(screen.getByRole("switch", { name: ROW }));
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(screen.getByRole("switch", { name: ROW })).toBeChecked();
  });

  it("says when the choice could not be loaded", async () => {
    queryClient.setDefaultOptions({ queries: { retry: false } });
    routeRequests(requestMock, {
      "query MyReadReceipts": () => {
        throw new Error("unreachable");
      },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ReadReceiptsSetting />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
