/** Which people a name written after `@` at the start of a message can also mean. */

/** A person or bot a message can mention, by what they are called. */
export interface NamedPerson {
  userId: string;
  username: string | null;
  /** The handle as it reads, without the `@`. */
  mention: string | null;
  /** The whole handle, without the `@`. */
  handle: string | null;
  displayName: string | null;
  isBot?: boolean;
}

const NAME_END = /^(?:[\s,.:;!?]|$)/u;

/** The people whose username, handle or display name is `name`, in any case. */
export function peopleNamed<T extends NamedPerson>(name: string, people: readonly T[]): T[] {
  const wanted = name.toLowerCase();
  return people.filter(({ username, mention, handle, displayName }) =>
    [username, mention, handle, displayName].some((called) => called?.toLowerCase() === wanted),
  );
}

/**
 * Whether the message's first mention is surely a person's and no team's: a name picked from the
 * list, or a whole handle that only starts with the team's name.
 *
 * @param text - The message, which starts with `@`.
 * @param name - The name of a team or a lead it starts with.
 * @param picked - The names picked from the list as people.
 * @param people - The people offered there.
 */
export function mentionsPerson(
  text: string,
  name: string,
  picked: Iterable<string>,
  people: readonly NamedPerson[],
): boolean {
  const typed = text.slice(1).toLowerCase();
  const starts = (called: string): boolean =>
    typed.startsWith(called.toLowerCase()) && NAME_END.test(typed.slice(called.length));
  return (
    [...picked].some((called) => called.length >= name.length && starts(called)) ||
    people.some(({ handle }) => handle !== null && handle.length > name.length && starts(handle))
  );
}
