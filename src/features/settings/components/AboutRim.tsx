import { MoreInfo } from "../../../shared/ui/MoreInfo";
import { RimMark } from "../../../shared/brand/RimLogo";
import { OperatorDmPolicy } from "../../dm-policy/components/OperatorDmPolicy";
import { AboutLogFolder } from "../../updater/components/AboutLogFolder";
import { AboutNotices } from "../../updater/components/AboutNotices";
import { AboutUpdates, AboutVersion } from "../../updater/components/AboutUpdates";
import {
  AboutServerApiBanner,
  AboutServerFeatures,
  AboutServerVersion,
} from "../../updater/components/AboutServer";
import { InstanceNotice } from "../../updater/components/InstanceNotice";
import { keystrokeLabel } from "../../commands/runtime/keystrokeLabel";

/** What each part of RIM is for, one line each, as About lists them. */
function whatsInRim(): readonly string[] {
  return [
    `Commands: everything you can click, also from ${keystrokeLabel("Ctrl+K")} or a key`,
    "Macros: your own actions, made of commands",
    "Pipelines: do something when something happens in a workspace",
    "Lenses: filtered views of a channel",
    "Plugins: tools beside the conversation, with only the permissions you grant",
    "Assistant: an AI panel with your own key (desktop)",
    "Agents: programs on your computer, such as Claude Code, with the access you grant (desktop)",
  ];
}

/** The places About links to: the project's site, its source, its licence and its security policy. */
const ABOUT_LINKS: readonly { label: string; href: string }[] = [
  { label: "Website", href: "https://rim-platform.org/" },
  { label: "Source", href: "https://github.com/rim-platform/rim-ui" },
  {
    label: "Licence (Apache-2.0)",
    href: "https://github.com/rim-platform/rim-ui/blob/master/LICENSE",
  },
  {
    label: "Security policy",
    href: "https://github.com/rim-platform/rim-ui/blob/master/SECURITY.md",
  },
];

/**
 * Settings → About: the app and server versions, the project's links and the update controls.
 */
export function AboutRim() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-rim-text">About RIM</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          The version of this app and of the server it is connected to.
        </p>
        <MoreInfo label="What's in RIM">
          <ul className="space-y-1">
            {whatsInRim().map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </MoreInfo>
      </div>

      <InstanceNotice />

      <div className="rounded-lg border border-rim-line bg-rim-panel p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-rim-void text-rim-text">
            <RimMark className="h-7 w-7" />
          </div>
          <div>
            <p className="text-sm font-semibold text-rim-text">RIM</p>
            <AboutVersion />
            <AboutServerVersion />
            <AboutLogFolder />
          </div>
        </div>

        <AboutServerFeatures />

        <OperatorDmPolicy />

        <AboutServerApiBanner />

        <ul aria-label="Links" className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {ABOUT_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="text-rim-accent underline-offset-2 hover:underline"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </div>

      <AboutUpdates />

      <AboutNotices />
    </div>
  );
}
