export const queryKeys = {
  healthCheck: ["healthCheck"] as const,
  me: ["me"] as const,
  // Key identity: the signed-in account's key log, devices and profile card, and the accounts
  // on a server this desktop holds device keys for.
  myKeyIdentity: ["myKeyIdentity"] as const,
  deviceKeyStatus: (principalId: string, keySeq: number | null) =>
    ["deviceKeyStatus", principalId, keySeq] as const,
  deviceKeyAccounts: (endpoint: string) => ["deviceKeyAccounts", endpoint] as const,
  unsavedRecoveryKit: (principalId: string) => ["unsavedRecoveryKit", principalId] as const,
  // Where the identity key's backup in the history archive stands for this device.
  identityBackupStatus: (principalId: string, keySeq: number | null) =>
    ["identityBackupStatus", principalId, keySeq] as const,
  myServers: () => ["myServers"] as const,
  serverMembers: (serverId?: string) => ["serverMembers", serverId] as const,
  // The reason given for the viewer's timeout ending at `until`.
  myTimeoutReason: (workspaceId?: string, until?: string | null) =>
    ["myTimeoutReason", workspaceId, until ?? null] as const,
  server: (serverId?: string) => ["server", serverId] as const,
  // Moderation: active bans, and message reports filtered by status (null = all), with the
  // authors' principal ids when an instance operator reads the direct space's reports.
  serverBans: (serverId?: string) => ["serverBans", serverId] as const,
  memberMessageCounts: (serverId?: string, userId?: string, period?: string) =>
    ["memberMessageCounts", serverId, userId, period] as const,
  messageReports: (serverId?: string, status?: string | null, withAuthorPrincipal = false) =>
    ["messageReports", serverId, status ?? null, withAuthorPrincipal] as const,
  // One report with its verified encrypted content; under the reports root so a resolve
  // invalidates it too.
  messageReport: (serverId?: string, reportId?: string) =>
    ["messageReports", serverId, "report", reportId] as const,
  // A workspace's invites as its owner lists them, newest first.
  workspaceInvites: (serverId?: string) => ["workspaceInvites", serverId] as const,
  // A workspace's public link as its owner sees it: settings, the link and its use.
  publicJoinLink: (serverId?: string) => ["publicJoinLink", serverId] as const,
  // What a public link shows; keyed by the signed-in user, whose standing the answer carries.
  publicJoinLinkPreview: (token: string, userId?: string | null) =>
    ["publicJoinLinkPreview", token, userId ?? null] as const,
  // A workspace's open join requests, page by page; also the prefix of their count, so
  // invalidating it refreshes both.
  joinRequests: (serverId?: string) => ["joinRequests", serverId] as const,
  joinRequestCount: (serverId?: string) => ["joinRequests", serverId, "count"] as const,
  // The signed-in account's own open join requests.
  myJoinRequests: () => ["myJoinRequests"] as const,
  conversations: (workspaceId?: string) => ["conversations", workspaceId] as const,
  messages: (workspaceId?: string, conversationId?: string) =>
    ["messages", workspaceId, conversationId] as const,
  // The newest timeline page from the desktop app's local message cache. Its own root, so
  // invalidating `messages` (a server refetch) does not re-read the cache.
  cachedTimeline: (workspaceId?: string, conversationId?: string) =>
    ["cachedTimeline", workspaceId, conversationId] as const,
  threadByRoot: (workspaceId?: string, conversationId?: string, rootMessageId?: string) =>
    ["threadByRoot", workspaceId, conversationId, rootMessageId] as const,
  threadMessages: (workspaceId?: string, conversationId?: string, threadId?: string) =>
    ["threadMessages", workspaceId, conversationId, threadId] as const,
  // How many replies a thread has, asked for its root message.
  threadReplyCount: (workspaceId?: string, conversationId?: string, rootMessageId?: string) =>
    ["threadReplyCount", workspaceId, conversationId, rootMessageId] as const,
  // Every channel the viewer can see that is not archived (the browse list). Also the prefix of
  // `joinedChannels`, so invalidating it refreshes both lists.
  channels: (workspaceId?: string) => ["channels", workspaceId] as const,
  // Channels the viewer has joined, archived ones included (the sidebar list).
  joinedChannels: (workspaceId?: string) => ["channels", workspaceId, "joined"] as const,
  archivedChannels: (workspaceId?: string) => ["channels", workspaceId, "archived"] as const,
  // One conversation by id: the open conversation's header, composer gate and members panel.
  conversation: (workspaceId?: string, conversationId?: string) =>
    ["conversation", workspaceId, conversationId] as const,
  // A channel's latest removals, shown as lines in its timeline.
  conversationMemberRemovals: (workspaceId?: string, conversationId?: string) =>
    ["conversationMemberRemovals", workspaceId, conversationId] as const,
  // Keyed by workspace too: the list is fetched with the active workspace as context.
  commands: (surface?: string, workspaceId?: string) => ["commands", surface, workspaceId] as const,
  resolvedKeybinds: (workspaceId?: string) => ["resolvedKeybinds", workspaceId] as const,
  // The signed-in account's user commands with their saved steps, and one of them by id; the
  // `["userCommands"]` prefix covers both.
  userCommands: ["userCommands"] as const,
  userCommand: (id?: string | null) => ["userCommands", "byId", id ?? null] as const,
  // The account's macros with every field of their steps, read from the home server.
  accountMacros: ["userCommands", "account"] as const,
  // Every built-in and app command a macro step may name, as the home server lists them.
  macroStepCommands: ["macroStepCommands"] as const,
  // The workspace macros that stayed in their workspace when the account's macros moved.
  macroMovesStayed: (userId?: string) => ["macroMovesStayed", userId ?? null] as const,
  searchMessages: (workspaceId?: string, conversationId?: string, query?: string) =>
    ["searchMessages", workspaceId, conversationId, query] as const,
  // Whether a person has a message in the workspace that the viewer can read.
  hasPosted: (workspaceId?: string, authorId?: string) =>
    ["hasPosted", workspaceId, authorId] as const,
  // The search box's first page of one workspace's matches, in the all-workspaces scope.
  searchBoxMessages: (workspaceId: string, query: string) =>
    ["searchBoxMessages", workspaceId, query] as const,
  // Hits from the desktop app's local search index. Keyed by the signed-in user, as the cache
  // is per account.
  localSearchMessages: (
    workspaceId?: string,
    userId?: string,
    conversationId?: string,
    query?: string,
  ) => ["localSearchMessages", workspaceId, userId, conversationId, query] as const,
  pinnedMessages: (workspaceId?: string, conversationId?: string) =>
    ["pinnedMessages", workspaceId, conversationId] as const,
  customEmojis: (serverId?: string) => ["customEmojis", serverId] as const,
  bots: (serverId?: string) => ["bots", serverId] as const,
  botTokens: (botUserId?: string) => ["botTokens", botUserId] as const,
  incomingWebhooks: (serverId?: string) => ["incomingWebhooks", serverId] as const,
  webhookFormats: (serverId?: string) => ["webhookFormats", serverId] as const,
  plugins: () => ["plugins"] as const,
  // One plugin's settings form, apart from the list so reloading the list leaves an open form alone.
  pluginSettings: (pluginId: string) => ["pluginSettings", pluginId] as const,
  // A workspace's plugin registry, and each entry's verification on this device.
  workspacePlugins: (serverId?: string | null) => ["workspacePlugins", serverId] as const,
  // Whether this device holds the identity key that signs plugin manifests.
  pluginSigning: (principalId: string | null, keySeq: number | null) =>
    ["pluginSigning", principalId, keySeq] as const,
  workspacePluginChecks: (serverId?: string | null, hashes: readonly string[] = []) =>
    ["workspacePluginChecks", serverId, ...hashes] as const,
  macros: (serverId?: string) => ["macros", serverId] as const,
  lenses: (workspaceId?: string, conversationId?: string) =>
    ["lenses", workspaceId, conversationId] as const,
  lensMessages: (workspaceId?: string, conversationId?: string, lensId?: string) =>
    ["lensMessages", workspaceId, conversationId, lensId] as const,
  keybinds: (scope?: string, workspaceId?: string) => ["keybinds", scope, workspaceId] as const,
  unreadCounts: (workspaceId?: string) => ["unreadCounts", workspaceId] as const,
  /** Everything the Unreads page has read of one conversation, or of a whole workspace. */
  unreadGroupMessagesOf: (workspaceId: string, conversationId?: string) =>
    (conversationId
      ? ["unreadGroupMessages", workspaceId, conversationId]
      : ["unreadGroupMessages", workspaceId]) as readonly string[],
  /** One Unreads group's messages after `marker`, from the server or this device's store. */
  unreadGroupMessages: (
    workspaceId: string,
    conversationId: string,
    marker: string,
    source: "server" | "store",
  ) => ["unreadGroupMessages", workspaceId, conversationId, marker, source] as const,
  /** Which conversations of a workspace are muted, as the Unreads page reads it for each one. */
  unreadsMuted: (workspaceId: string) => ["unreadsMuted", workspaceId] as const,
  mutedConversations: (workspaceId?: string) => ["mutedConversations", workspaceId] as const,
  workspaceState: (serverId?: string, scope?: string, key?: string) =>
    ["workspaceState", serverId, scope ?? "SERVER", key] as const,
  workspaceStateList: (serverId?: string, scope?: string, prefix?: string) =>
    ["workspaceStateList", serverId, scope ?? "SERVER", prefix] as const,
  pipelines: (serverId?: string) => ["pipelines", serverId] as const,
  listAuditLog: (
    serverId?: string,
    actorUserId?: string,
    typedVerb?: string,
    after?: string,
    runId?: string,
  ) =>
    [
      "listAuditLog",
      serverId ?? null,
      actorUserId ?? null,
      typedVerb ?? null,
      after ?? null,
      runId ?? null,
    ] as const,
  serverConfig: () => ["serverConfig"] as const,
  // The server's release and API version; read once per session.
  serverInfo: ["serverInfo"] as const,
  // The account's Home layout as its home server keeps it.
  homeLayout: ["homeLayout"] as const,
  hostCapabilities: (hostServerId: string) => ["hostCapabilities", hostServerId] as const,
  spaceCapability: (spaceId: string | undefined, capability: string) =>
    ["spaceCapability", spaceId, capability] as const,
  // When the signed-in account's probation ends; under `me` so a refresh of the account covers it.
  probation: (userId?: string) => ["me", "probation", userId] as const,
  // Until when the operators locked the signed-in account's profile. Its own root, so a refresh
  // of `me` does not ask a server that refused it again.
  profileLock: (userId?: string) => ["profileLock", userId] as const,
  // Whether the server offers account deletion, and when the signed-in account's pending deletion
  // runs. Its own root, so a refresh of `me` does not ask a server that refused it again.
  accountDeletion: (userId?: string) => ["accountDeletion", userId] as const,
  previewInviteToken: (token: string) => ["previewInviteToken", token] as const,
  workspacePresence: (workspaceId?: string) => ["workspacePresence", workspaceId] as const,
  // Notification rules: the viewer's settings, inbox (keyed by the unread-only filter; the
  // `["notifications", serverId]` prefix covers both lists) and the bell's unread count.
  notificationSettings: (serverId?: string) => ["notificationSettings", serverId] as const,
  notifications: (serverId?: string, unreadOnly?: boolean) =>
    ["notifications", serverId, unreadOnly ?? false] as const,
  homeMentions: (serverId: string) => ["notifications", serverId, "home"] as const,
  unreadNotificationCount: (serverId?: string) => ["unreadNotificationCount", serverId] as const,
  // The relay: contacts, the people the caller blocked, the DM request inbox (keyed by status
  // filter; the `["dmRequests"]` prefix covers every list) and a person's identity as their relay
  // serves it.
  relayContacts: ["relayContacts"] as const,
  myBlockedPrincipals: ["myBlockedPrincipals"] as const,
  dmRequests: (status?: string | null) => ["dmRequests", status ?? null] as const,
  remoteIdentity: (principalId?: string) => ["remoteIdentity", principalId] as const,
  // Who may start a DM: the caller's own choices, a workspace's policy, and whether the other
  // member of a direct conversation still has the caller's request pending.
  myDmSettings: ["myDmSettings"] as const,
  // Read receipts in direct conversations: the caller's one choice, and how far each member of
  // one conversation has read.
  myReadReceipts: ["myReadReceipts"] as const,
  directReadReceipt: (workspaceId?: string, conversationId?: string) =>
    ["directReadReceipt", workspaceId, conversationId] as const,
  workspaceDmPolicy: (workspaceId?: string) => ["workspaceDmPolicy", workspaceId] as const,
  dmRequestPending: (workspaceId?: string, conversationId?: string) =>
    ["dmRequestPending", workspaceId, conversationId] as const,
  // Whether the signed-in account is an instance operator; under `me` like probation.
  instanceOperator: (userId?: string) => ["me", "instanceOperator", userId] as const,
  // The instance moderation queue: abuse reports keyed by the open-only filter, principal blocks
  // and the IP deny list. The `["instanceModeration"]` prefix covers all three.
  instanceReports: (openOnly: boolean) => ["instanceModeration", "reports", openOnly] as const,
  instancePrincipalBlocks: ["instanceModeration", "principalBlocks"] as const,
  instanceIpBlocks: ["instanceModeration", "ipBlocks"] as const,
};

/**
 * Query-key roots holding volatile server state scoped to one workspace (server).
 * A WS reconnect invalidates only these for the active workspace instead of the
 * whole cache. Each root keys the workspace/server id at position [1], so the prefix
 * [root, workspaceId] matches every query for that workspace.
 */
export const VOLATILE_WORKSPACE_KEY_ROOTS = [
  "messages",
  "conversations",
  "conversation",
  "conversationMemberRemovals",
  "channels",
  "threadByRoot",
  "threadMessages",
  "threadReplyCount",
  "pinnedMessages",
  "searchMessages",
  "lenses",
  "lensMessages",
  "unreadCounts",
  "directReadReceipt",
  "unreadGroupMessages",
  "unreadsMuted",
  "mutedConversations",
  "workspacePresence",
  "serverMembers",
  "myTimeoutReason",
  "server",
  "serverBans",
  "messageReports",
  "publicJoinLink",
  "joinRequests",
  "customEmojis",
  "workspaceState",
  "workspaceStateList",
  "pipelines",
  "macros",
  "resolvedKeybinds",
  "notificationSettings",
  "notifications",
  "unreadNotificationCount",
] as const;
