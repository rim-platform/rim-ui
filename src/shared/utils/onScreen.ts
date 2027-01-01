/**
 * Whether `element` is on screen in its window with nothing over it, judged at one point: a
 * quarter of the way across, halfway down. False for `null` and for an element that takes no space.
 */
export function isUncovered(element: HTMLElement | null): boolean {
  if (!element) return false;
  const { left, top, width, height } = element.getBoundingClientRect();
  if (width === 0 || height === 0) return false;
  const front = element.ownerDocument.elementFromPoint(left + width / 4, top + height / 2);
  return front !== null && element.contains(front);
}
