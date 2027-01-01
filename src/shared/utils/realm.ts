/**
 * Type guards for DOM nodes of any RIM window, and the window a node belongs to. Each window has
 * DOM classes of its own, so `instanceof` is false for a node of another window.
 */

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/** Whether `value` is a DOM node. */
export function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Partial<Node>).nodeType === "number" &&
    typeof (value as Partial<Node>).nodeName === "string"
  );
}

/** Whether `value` is an element, of HTML or any other markup. */
export function isElement(value: unknown): value is Element {
  return isNode(value) && value.nodeType === 1;
}

/** Whether `value` is an HTML element. */
export function isHTMLElement(value: unknown): value is HTMLElement {
  return isElement(value) && value.namespaceURI === HTML_NAMESPACE;
}

/** Whether `value` is the HTML element with the lowercase tag name `tag`. */
function hasTag(value: unknown, tag: string): boolean {
  return isHTMLElement(value) && value.tagName.toLowerCase() === tag;
}

/** Whether `value` is an `<input>`. */
export function isInput(value: unknown): value is HTMLInputElement {
  return hasTag(value, "input");
}

/** Whether `value` is a `<textarea>`. */
export function isTextArea(value: unknown): value is HTMLTextAreaElement {
  return hasTag(value, "textarea");
}

/** Whether `value` is a `<select>`. */
export function isSelect(value: unknown): value is HTMLSelectElement {
  return hasTag(value, "select");
}

/** Whether `value` is an `<iframe>`. */
export function isIframe(value: unknown): value is HTMLIFrameElement {
  return hasTag(value, "iframe");
}

/** The window `node` is shown in; the main window for a node of its document or of none. */
export function windowOf(node: Node): Window {
  const doc = node.nodeType === 9 ? (node as Document) : node.ownerDocument;
  return !doc || doc === document ? window : (doc.defaultView ?? window);
}
