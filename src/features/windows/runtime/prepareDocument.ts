const STYLES = 'link[rel~="stylesheet"], style';

/** Copies an element's attributes, but not its inline style, which is the page's state. */
function copyAttributes(from: Element, to: Element): void {
  for (const { name, value } of from.attributes) {
    if (name !== "style") to.setAttribute(name, value);
  }
}

/** A copy of a stylesheet of the main page, for `doc`. */
function copyStyle(style: HTMLLinkElement | HTMLStyleElement, doc: Document): Element {
  const copy = doc.importNode(style, true);
  if ("href" in copy && "href" in style) copy.href = style.href;
  return copy;
}

/** Whether a node of the main page's head is a stylesheet. */
function isStyle(node: Node): node is HTMLLinkElement | HTMLStyleElement {
  return node instanceof Element && node.matches(STYLES);
}

/**
 * Makes the empty document of a new window look like the main page's: its language, its classes
 * and its stylesheets, also those the main page adds or removes later.
 *
 * @param win - The new window.
 * @returns The element to draw in, and a function that stops following the stylesheets.
 */
export function prepareDocument(win: Window): { root: HTMLElement; stop: () => void } {
  const doc = win.document;
  copyAttributes(document.documentElement, doc.documentElement);
  copyAttributes(document.body, doc.body);
  const copies = new Map<Node, Element>();
  const add = (node: Node) => {
    if (!isStyle(node) || copies.has(node)) return;
    const copy = copyStyle(node, doc);
    copies.set(node, copy);
    doc.head.append(copy);
  };
  document.head.querySelectorAll(STYLES).forEach(add);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.removedNodes) {
        copies.get(node)?.remove();
        copies.delete(node);
      }
      change.addedNodes.forEach(add);
    }
  });
  observer.observe(document.head, { childList: true });
  const root = doc.createElement("div");
  root.id = "root";
  doc.body.append(root);
  return { root, stop: () => observer.disconnect() };
}
