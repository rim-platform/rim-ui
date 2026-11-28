import { afterEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.hoisted(() => vi.fn());
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));

import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { fakeServerInfo } from "../../../test/serverInfo";
import {
  BOT_DISCLOSURE,
  MESSAGE_EDITED_AT,
  MESSAGE_FLAG,
  MESSAGE_POSTED_VIA,
} from "../../updater/api/serverCapabilities";
import {
  fetchMessageChanges,
  MESSAGE_CHANGES_QUERY,
  MESSAGE_CHANGES_WITH_AGENTS_QUERY,
  MESSAGE_CHANGES_WITH_FLAGS_QUERY,
} from "./messageCache";

describe("fetchMessageChanges", () => {
  afterEach(() => {
    queryClient.clear();
    requestMock.mockReset();
  });

  it("asks for the newest message fields the server lists", async () => {
    const cases = [
      {
        capabilities: [MESSAGE_EDITED_AT, MESSAGE_FLAG, BOT_DISCLOSURE, MESSAGE_POSTED_VIA],
        document: MESSAGE_CHANGES_WITH_AGENTS_QUERY,
      },
      {
        capabilities: [MESSAGE_EDITED_AT, MESSAGE_FLAG],
        document: MESSAGE_CHANGES_WITH_FLAGS_QUERY,
      },
      { capabilities: [], document: MESSAGE_CHANGES_QUERY },
    ];
    for (const { capabilities, document } of cases) {
      queryClient.setQueryData(queryKeys.serverInfo, fakeServerInfo({}, { capabilities }));
      requestMock.mockResolvedValueOnce({ messageChanges: [] });
      await fetchMessageChanges({ serverId: "ws-1", conversations: [] });
      expect(requestMock).toHaveBeenLastCalledWith(document, expect.anything());
    }
    expect(MESSAGE_CHANGES_WITH_AGENTS_QUERY).toContain("postedVia");
    expect(MESSAGE_CHANGES_WITH_FLAGS_QUERY).not.toContain("postedVia");
  });
});
