import { useRef, useState } from "react";

import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { DropdownMenu } from "../../../shared/ui/DropdownMenu";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { ACP_PRESETS, type AcpPreset } from "../acp/acpPresets";
import type { InstalledAgent } from "../acp/agentInstaller";
import { addAgentProgram } from "../acp/agentPrograms";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { AgentCatalogList } from "./AgentCatalogList";
import { AgentProgramDialog, type AgentProgramDialogTarget } from "./AgentProgramDialog";
import { AgentSignInDialog } from "./AgentSignInDialog";
import type { ProgramFacts } from "./programLookup";

/** What the section says about what RIM starts. */
export const PROGRAMS_NOTE =
  "RIM starts these programs as you, with access to your files. Each one is asked about in a system dialog first.";

/** The toast when a removed program could not be taken off the allowed list. */
export const FORGET_FAILED = "RIM could not forget that it may start this program.";

/**
 * Settings > Agents, More, Supported agents: the agents RIM can install, update and remove, and
 * adding a program RIM may start that it did not install.
 *
 * @param facts - The installer and the program lookup the page shares with its agent rows.
 */
export function AgentProgramsSection({ facts }: { facts: ProgramFacts }) {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const { installer, found } = facts;
  const [dialog, setDialog] = useState<AgentProgramDialogTarget | null>(null);
  const [removingFiles, setRemovingFiles] = useState<{
    preset: AcpPreset;
    installed: InstalledAgent;
  } | null>(null);
  const [signingIn, setSigningIn] = useState<AgentProgramProfile | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const addInstalled = (preset: AcpPreset, installed: InstalledAgent) => {
    addAgentProgram({
      name: preset.name,
      program: installed.program,
      args: installed.args,
      defaultFolder: null,
      presetId: preset.id,
    }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : `${preset.name} was not added.`);
    });
  };

  const menuItems = [
    ...ACP_PRESETS.map((preset) => ({
      id: preset.id,
      label: preset.name,
      detail: found.get(preset.program) === null ? "Not found" : undefined,
      onSelect: () =>
        setDialog({
          mode: "add",
          preset,
          found: found.has(preset.program) ? found.get(preset.program) != null : null,
        }),
    })),
    {
      id: "custom",
      label: "Custom…",
      separatorBefore: true,
      onSelect: () => setDialog({ mode: "add", preset: null, found: null }),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 basis-48 text-sm text-rim-text-muted">{PROGRAMS_NOTE}</p>
        <Button
          ref={addRef}
          type="button"
          variant="secondary"
          size="sm"
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
          onClick={() => {
            if (menuAt) {
              setMenuAt(null);
              return;
            }
            const rect = addRef.current?.getBoundingClientRect();
            setMenuAt({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
          }}
        >
          Add a program
        </Button>
      </div>

      <AgentCatalogList
        installer={installer}
        found={found}
        profiles={profiles}
        onAddFound={(preset) =>
          setDialog({ mode: "add", preset, found: found.get(preset.program) != null })
        }
        onAddInstalled={addInstalled}
        onRemoveFiles={(preset, installed) => setRemovingFiles({ preset, installed })}
        onSignIn={setSigningIn}
      />

      {menuAt && (
        <DropdownMenu
          label="Add an agent RIM can start"
          position={menuAt}
          anchorRef={addRef}
          closeOnSelect
          onClose={() => setMenuAt(null)}
          items={menuItems}
        />
      )}

      {dialog && <AgentProgramDialog target={dialog} onClose={() => setDialog(null)} />}

      {signingIn && <AgentSignInDialog profile={signingIn} onClose={() => setSigningIn(null)} />}

      {removingFiles && (
        <ConfirmActionDialog
          title={`Remove ${removingFiles.preset.name}'s files from this computer?`}
          description={`Its sessions stop working until you install it again. RIM also stops starting it and disconnects the agent it made for it.`}
          confirmLabel="Remove files"
          danger
          onConfirm={() => {
            const { installed } = removingFiles;
            setRemovingFiles(null);
            void installer.remove(installed);
          }}
          onClose={() => setRemovingFiles(null)}
        />
      )}
    </div>
  );
}
