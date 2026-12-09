/**
 * The desktop's `home_fetch` command as a test sees it: the answer it returns and the request
 * arguments it receives.
 */

/** What `home_fetch` receives besides the body. */
export interface HomeFetchArgs {
  url: string;
  method: string;
  headers: [string, string][];
}

/**
 * An answer as `home_fetch` frames it: the head's JSON length (big-endian u32), the head's JSON,
 * then the body.
 */
export function homeAnswer(
  status: number,
  headers: [string, string][] = [],
  body: Uint8Array | string = "",
): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify({ status, headers }));
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  const out = new Uint8Array(4 + head.length + bytes.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(bytes, 4 + head.length);
  return out.buffer;
}

/** The arguments a `home_fetch` call carried in its `x-rim-args` header. */
export function homeArgs(options: unknown): HomeFetchArgs {
  const header = (options as { headers: Record<string, string> }).headers["x-rim-args"];
  const base64 = header.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as HomeFetchArgs;
}
