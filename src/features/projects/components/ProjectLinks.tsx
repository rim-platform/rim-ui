import { useId, useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { showInvisibleCharacters } from "../../agents/runtime/invisibleCharacters";
import { ExternalLink } from "../../auth/components/ExternalLink";
import {
  PROJECT_LINKS_LIMIT,
  readWebAddress,
  useProjectsStore,
  type Project,
} from "../state/useProjectsStore";

/** The longest title a link can have. */
const LINK_TITLE_LENGTH = 120;

/** What the form says of an address that is not a web page's. */
export const WEB_ADDRESS_NEEDED = "Write an address that starts with http:// or https://.";

const LABEL_CLASS = "mb-1 block text-xs text-rim-text-muted";
const FIELD_CLASS =
  "w-full rounded-lg border border-rim-line bg-rim-void px-2 py-1.5 text-sm text-rim-text outline-none transition focus:border-rim-accent/40";

/** Asks for a link's title and address. Without a title, the address stands for it. */
function AddLinkForm({
  onAdd,
  onClose,
}: {
  onAdd: (title: string, url: string) => void;
  onClose: () => void;
}) {
  const baseId = useId();
  const [title, setTitle] = useState("");
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState(false);
  return (
    <form
      noValidate
      aria-label="Add a link"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const url = readWebAddress(address);
        if (url === null) setProblem(true);
        else onAdd(title.trim() === "" ? url : title.trim(), url);
      }}
    >
      <div>
        <label htmlFor={`${baseId}-title`} className={LABEL_CLASS}>
          Title
        </label>
        <input
          id={`${baseId}-title`}
          type="text"
          autoFocus
          maxLength={LINK_TITLE_LENGTH}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className={FIELD_CLASS}
        />
      </div>
      <div>
        <label htmlFor={`${baseId}-url`} className={LABEL_CLASS}>
          URL
        </label>
        <input
          id={`${baseId}-url`}
          type="url"
          value={address}
          onChange={(event) => {
            setAddress(event.target.value);
            setProblem(false);
          }}
          aria-invalid={problem}
          aria-describedby={problem ? `${baseId}-problem` : undefined}
          className={FIELD_CLASS}
        />
        {problem && (
          <p id={`${baseId}-problem`} role="alert" className="mt-1 text-xs text-rim-danger">
            {WEB_ADDRESS_NEEDED}
          </p>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Add link
        </Button>
      </div>
    </form>
  );
}

/** A project's links, each opening outside the app, with Remove and a way to add one. */
export function ProjectLinks({ project }: { project: Project }) {
  const [adding, setAdding] = useState(false);
  const { links } = project.about;
  const setLinks = useProjectsStore((s) => s.setLinks);
  return (
    <div className="space-y-2">
      {links.length > 0 && (
        <ul aria-label="Links" className="space-y-1">
          {links.map((link) => {
            const title = showInvisibleCharacters(link.title);
            return (
              <li key={link.id} className="flex items-center justify-between gap-2">
                <ExternalLink
                  href={link.url}
                  className="min-w-0 break-words rounded text-sm text-rim-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                >
                  {title}
                </ExternalLink>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${title}`}
                  onClick={() =>
                    setLinks(
                      project.id,
                      links.filter((other) => other.id !== link.id),
                    )
                  }
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {links.length >= PROJECT_LINKS_LIMIT ? (
        <p className="text-xs text-rim-text-muted">
          A project keeps at most {PROJECT_LINKS_LIMIT} links.
        </p>
      ) : adding ? (
        <AddLinkForm
          onClose={() => setAdding(false)}
          onAdd={(title, url) => {
            setLinks(project.id, [...links, { id: crypto.randomUUID(), title, url }]);
            setAdding(false);
          }}
        />
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={() => setAdding(true)}>
          Add a link
        </Button>
      )}
    </div>
  );
}
