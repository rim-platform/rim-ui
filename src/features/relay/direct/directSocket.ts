/**
 * A `WebSocket` for `graphql-ws` to another server, whose bytes travel through the Tauri side,
 * which opens the socket with that server's session cookie. The URL names the server:
 * `rim-direct://<server id>`.
 */

import { BridgedSocket, type SocketLink } from "../../../core/graphql/bridgedSocket";
import { directTransport, type SocketOpener } from "./directTransport";

/** The commands behind a direct socket to `serverId`, or `null` where none can carry one. */
function directLink(serverId: string, opener: SocketOpener | null): SocketLink | null {
  if (!opener) return null;
  return {
    open: (protocol, onEvent) => opener.open(serverId, protocol, onEvent),
    send: (...args: Parameters<SocketOpener["send"]>) => opener.send(...args),
    close: (...args: Parameters<SocketOpener["close"]>) => opener.close(...args),
  };
}

export class DirectSocket extends BridgedSocket {
  constructor(url: string, protocol?: string | string[]) {
    const serverId = url.replace(/^rim-direct:\/\//, "").split("/")[0];
    super(
      url,
      protocol,
      directLink(serverId, directTransport().sockets),
      "this app cannot connect directly",
    );
  }
}
