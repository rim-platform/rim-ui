import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { registerSealedStore, sealedStateStorage } from "../../../core/accountVault/sealedStorage";
import type { AgentGrants } from "../runtime/grants";
import { cleanName, mintToken, type MintedToken } from "../runtime/pairing";
import { ASK, postingWithin, readPosting, type AgentPosting } from "../runtime/posting";

/** What one agent may run from one plugin, tied to the manifest it was approved for. */
export interface PluginApproval {
  manifestHash: string;
  commandIds: string[];
}

/** A program on this computer the person connected to RIM. */
export interface ConnectedAgent {
  id: string;
  /** What the program calls itself, cleaned. */
  name: string;
  /** SHA-256 of its token, unpadded base64url. The token itself is not kept. */
  tokenHash: string;
  /** When it was connected, ISO 8601. */
  pairedAt: string;
  /** What it may read. Everything starts off. */
  grants: AgentGrants;
  /** What it may run, by plugin id. Everything starts off. */
  pluginApprovals: Record<string, PluginApproval>;
  /** The ids of RIM's own commands it may ask to run. Everything starts off. */
  commandApprovals: string[];
  /** When its grants or approvals last changed, ISO 8601; a run does not span the change. */
  scopeChangedAt?: string;
  /** When it last made an authenticated request to the bridge, ISO 8601. */
  lastSeenAt?: string;
  /** The project this identity reads for, or `null` for one of its own. */
  projectId: string | null;
  /**
   * Whether it was added in the app and has not reached RIM yet: its token was shown, but it
   * has made no authenticated request. Left out when not.
   */
  setupPending?: boolean;
  /**
   * Whether the person paused it: RIM refuses its requests and won't start its program, and
   * keeps its token and grants. Left out when not.
   */
  paused?: boolean;
  /**
   * The id of the project team whose lead identity it is, which alone gets a lead's tools. Left
   * out when it is none.
   */
  leadOf?: string;
  /**
   * The session key of the lead this identity was made for, whose workers alone it reaches. Left
   * out when it is no lead's.
   */
  leadKey?: string;
  /**
   * The session key of the team worker this identity was made for. Left out when it is no
   * worker's.
   */
  workerKey?: string;
  /**
   * Where it posts without asking the person, for an agent of its own only: a project's agents
   * follow their project's setting. Left out when it asks every time.
   */
  posting?: AgentPosting;
}

interface ConnectedAgentsState {
  agents: ConnectedAgent[];
  add: (agent: ConnectedAgent) => void;
  revoke: (id: string) => void;
  /** Renames an agent, cleaned as a pairing program's name is; a name that cleans to nothing is ignored. */
  rename: (id: string, name: string) => void;
  /** Replaces what the agent may read, and takes what it can no longer read out of where it posts. */
  setGrants: (id: string, grants: AgentGrants) => void;
  /**
   * Sets where an agent of its own posts without asking, kept to what it can read. Does nothing
   * for a project's agent.
   */
  setPosting: (id: string, posting: AgentPosting) => void;
  /** Notes that what the project's agents may do changed; its workers' identities are left out. */
  noteProjectScopeChanged: (projectId: string) => void;
  /** Keeps an approval for one plugin, or with `null` takes it away. */
  setPluginApprovals: (id: string, pluginId: string, approval: PluginApproval | null) => void;
  /** Replaces the RIM commands the agent may ask to run. */
  setCommandApprovals: (id: string, commandIds: string[]) => void;
  /**
   * Notes that the agent was seen at `at`, which also ends a pending setup; a note within a
   * minute of the last one is skipped unless the setup was pending.
   */
  touch: (id: string, at: string) => void;
  /**
   * Gives an agent a new token, keeping its id, name and grants; the old token stops working,
   * and the agent counts as not set up until it first connects with the new one.
   *
   * @param minted - The token to give it, already minted; a new one when it is left out.
   * @returns The new plain token, or `null` when the agent is gone.
   */
  rotateToken: (id: string, minted?: MintedToken) => Promise<string | null>;
  /** Pauses an agent: RIM refuses it until it is resumed. */
  pause: (id: string) => void;
  /** Resumes a paused agent. */
  resume: (id: string) => void;
}

/** The least time between two stored `lastSeenAt` stamps of one agent, in milliseconds. */
const TOUCH_INTERVAL_MS = 60_000;

/**
 * The stored shape's version: 1 added `commandApprovals`, 2 marks a lead with its team's id, 3
 * added `posting` and `workerKey`.
 */
const STORE_VERSION = 3;

/** `agent` posting without asking where `posting` says and it can read, which is left out for none. */
function withPosting(agent: ConnectedAgent, posting: AgentPosting): ConnectedAgent {
  const { posting: _before, ...rest } = agent;
  const kept = agent.projectId === null ? postingWithin(posting, agent.grants ?? {}) : ASK;
  return kept.kind === "ask" ? rest : { ...rest, posting: kept };
}

/**
 * Brings stored agents up to the current shape: an agent stored before `commandApprovals`
 * existed gets none, a missing `pluginApprovals` becomes none, a `projectId` that is not a
 * non-empty string becomes `null`, a `lastSeenAt` that is not a string is dropped,
 * `setupPending` and `paused` are kept only when they are `true`, `leadOf`, `leadKey` and
 * `workerKey` only when they are non-empty strings, and a `lead` mark without a team is dropped.
 * A `posting` is kept only when it is well formed, on an agent of its own, for what it can read.
 *
 * @param persisted - What the storage held, of any version.
 * @returns The state with every agent in the current shape.
 */
export function migrateConnectedAgents(persisted: unknown): { agents: ConnectedAgent[] } {
  const stored = (persisted as { agents?: unknown } | null | undefined)?.agents;
  const agents = Array.isArray(stored) ? (stored as Partial<ConnectedAgent>[]) : [];
  return {
    agents: agents.map((stored) => {
      const { lastSeenAt, setupPending, paused, leadOf, leadKey, workerKey, posting, ...fields } =
        stored;
      const { lead: _lead, ...agent } = fields as Partial<ConnectedAgent> & { lead?: unknown };
      const migrated = {
        ...agent,
        ...(typeof lastSeenAt === "string" ? { lastSeenAt } : {}),
        ...(setupPending === true ? { setupPending } : {}),
        ...(paused === true ? { paused } : {}),
        ...(typeof leadOf === "string" && leadOf !== "" ? { leadOf } : {}),
        ...(typeof leadKey === "string" && leadKey !== "" ? { leadKey } : {}),
        ...(typeof workerKey === "string" && workerKey !== "" ? { workerKey } : {}),
        pluginApprovals: agent.pluginApprovals ?? {},
        commandApprovals: Array.isArray(agent.commandApprovals) ? agent.commandApprovals : [],
        projectId:
          typeof agent.projectId === "string" && agent.projectId !== "" ? agent.projectId : null,
      } as ConnectedAgent;
      return withPosting(migrated, readPosting(posting));
    }),
  };
}

/** The programs connected to this account on this device, sealed under the account vault. */
export const useConnectedAgentsStore = create<ConnectedAgentsState>()(
  persist(
    (set, get) => ({
      agents: [],
      add: (agent) => set((state) => ({ agents: [...state.agents, agent] })),
      revoke: (id) => set((state) => ({ agents: state.agents.filter((agent) => agent.id !== id) })),
      rename: (id, name) => {
        const cleaned = cleanName(name);
        if (cleaned === null) return;
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id ? { ...agent, name: cleaned } : agent,
          ),
        }));
      },
      setGrants: (id, grants) =>
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id
              ? withPosting(
                  { ...agent, grants, scopeChangedAt: new Date().toISOString() },
                  readPosting(agent.posting),
                )
              : agent,
          ),
        })),
      setPosting: (id, posting) =>
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id && agent.projectId === null
              ? withPosting(
                  { ...agent, scopeChangedAt: new Date().toISOString() },
                  readPosting(posting),
                )
              : agent,
          ),
        })),
      noteProjectScopeChanged: (projectId) =>
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.projectId === projectId && agent.workerKey === undefined
              ? { ...agent, scopeChangedAt: new Date().toISOString() }
              : agent,
          ),
        })),
      setPluginApprovals: (id, pluginId, approval) =>
        set((state) => ({
          agents: state.agents.map((agent) => {
            if (agent.id !== id) return agent;
            const { [pluginId]: _previous, ...others } = agent.pluginApprovals ?? {};
            return {
              ...agent,
              scopeChangedAt: new Date().toISOString(),
              pluginApprovals: approval ? { ...others, [pluginId]: approval } : others,
            };
          }),
        })),
      setCommandApprovals: (id, commandIds) =>
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id
              ? {
                  ...agent,
                  scopeChangedAt: new Date().toISOString(),
                  commandApprovals: [...new Set(commandIds)],
                }
              : agent,
          ),
        })),
      touch: (id, at) => {
        const agent = get().agents.find((candidate) => candidate.id === id);
        if (!agent) return;
        if (agent.lastSeenAt !== undefined && agent.setupPending !== true) {
          const elapsed = Date.parse(at) - Date.parse(agent.lastSeenAt);
          if (elapsed < TOUCH_INTERVAL_MS) return;
        }
        set((state) => ({
          agents: state.agents.map((candidate) => {
            if (candidate.id !== id) return candidate;
            const { setupPending: _ended, ...rest } = candidate;
            return { ...rest, lastSeenAt: at };
          }),
        }));
      },
      rotateToken: async (id, minted) => {
        if (!get().agents.some((agent) => agent.id === id)) return null;
        const { token, tokenHash } = minted ?? (await mintToken());
        if (!get().agents.some((agent) => agent.id === id)) return null;
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id ? { ...agent, tokenHash, setupPending: true } : agent,
          ),
        }));
        return token;
      },
      pause: (id) =>
        set((state) => ({
          agents: state.agents.map((agent) =>
            agent.id === id ? { ...agent, paused: true } : agent,
          ),
        })),
      resume: (id) =>
        set((state) => ({
          agents: state.agents.map((agent) => {
            if (agent.id !== id) return agent;
            const { paused: _ended, ...rest } = agent;
            return rest;
          }),
        })),
    }),
    {
      name: "rim-connected-agents",
      storage: createJSONStorage(() => sealedStateStorage),
      skipHydration: true,
      version: STORE_VERSION,
      migrate: (persisted) => migrateConnectedAgents(persisted) as ConnectedAgentsState,
    },
  ),
);
registerSealedStore(useConnectedAgentsStore);
