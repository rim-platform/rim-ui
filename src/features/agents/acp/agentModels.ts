import { homeDir } from "@tauri-apps/api/path";

import { AcpClient } from "./acpClient";
import { openAcpConnection } from "./acpConnection";
import { ADD_AGAIN, isAuthRequired, needsSignInSentence, offeredModels } from "./agentSession";
import {
  cleanKnownModels,
  useAgentProgramsStore,
  type AgentProgramProfile,
  type KnownModels,
} from "../state/useAgentProgramsStore";

/** How long a probe may take before it gives up, in milliseconds. */
export const PROBE_TIMEOUT_MS = 30_000;

/** How old a program's known models may be before the project form asks again, in milliseconds. */
export const KNOWN_MODELS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** What a probe reaches outside itself; tests replace these. */
export interface ModelProbeDeps {
  openConnection: typeof openAcpConnection;
  homeFolder: () => Promise<string>;
  timeoutMs: number;
}

const DEFAULT_DEPS: ModelProbeDeps = {
  openConnection: openAcpConnection,
  homeFolder: homeDir,
  timeoutMs: PROBE_TIMEOUT_MS,
};

/** Replaces what probes reach outside themselves, for tests; `null` puts the app's back. */
let deps: ModelProbeDeps = DEFAULT_DEPS;
export function setModelProbeDepsForTests(next: Partial<ModelProbeDeps> | null): void {
  deps = { ...DEFAULT_DEPS, ...next };
}

/** The probes running now, by profile id. */
const inFlight = new Map<string, Promise<KnownModels>>();

/** Whether `known` is missing or older than {@link KNOWN_MODELS_MAX_AGE_MS}. */
export function knownModelsStale(known: KnownModels | null | undefined, now = Date.now()): boolean {
  if (!known) return true;
  const seen = Date.parse(known.seenAt);
  return Number.isNaN(seen) || now - seen > KNOWN_MODELS_MAX_AGE_MS;
}

async function run(profile: AgentProgramProfile, cwd: string | null): Promise<KnownModels> {
  const { openConnection, homeFolder, timeoutMs } = deps;
  if (profile.resolvedProgram === null) throw new Error(ADD_AGAIN);
  const folder = cwd ?? profile.defaultFolder ?? (await homeFolder());
  const connection = await openConnection({
    program: profile.resolvedProgram,
    args: profile.args,
    cwd: folder,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${profile.name} did not answer in time.`)),
      timeoutMs,
    );
  });
  try {
    const client = new AcpClient(connection, {
      onUpdate: () => {},
      onPermission: () => Promise.resolve({ outcome: "cancelled" }),
    });
    const opening = (async () => {
      await client.initialize();
      return client.newSession({ cwd: folder, mcpServers: [] });
    })();
    // Once the time is up, stopping the program fails the opening too; nobody waits for it then.
    opening.catch(() => {});
    const opened = await Promise.race([opening, timedOut]);
    const offered = offeredModels({
      configOptions: opened.configOptions ?? [],
      models: opened.models,
    });
    const known = offered
      ? cleanKnownModels(
          offered.configId,
          offered.options,
          new Date().toISOString(),
          offered.current,
        )
      : null;
    if (known === null) throw new Error(`${profile.name} offers no models to choose.`);
    return known;
  } catch (error) {
    if (isAuthRequired(error)) throw new Error(needsSignInSentence(profile.name), { cause: error });
    throw error instanceof Error && error.message !== ""
      ? error
      : new Error(`${profile.name} could not be started.`);
  } finally {
    clearTimeout(timer);
    await connection.stop().catch(() => {});
  }
}

/**
 * Starts an agent program briefly, only to ask which models it offers, and keeps them for the
 * program. It opens one session, sends no identity and no prompt, and leaves no session in the
 * lists. Only one probe runs per program: a second call gets the first's answer.
 *
 * @param profile - The program.
 * @param cwd - The folder to start it in, a full path, or `null` for its default folder or the
 *   home folder.
 * @returns The models. Rejects with a short sentence when the program could not be started or
 *   offers none.
 */
export function probeAgentModels(
  profile: AgentProgramProfile,
  cwd: string | null,
): Promise<KnownModels> {
  const running = inFlight.get(profile.id);
  if (running) return running;
  const probe = run(profile, cwd)
    .then((known) => {
      const programs = useAgentProgramsStore.getState();
      if (programs.profiles.some((item) => item.id === profile.id)) {
        programs.update(profile.id, { knownModels: known });
      }
      return known;
    })
    .finally(() => inFlight.delete(profile.id));
  inFlight.set(profile.id, probe);
  return probe;
}
