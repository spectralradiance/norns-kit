/** UTF-8 text ↔ base64, which the host APIs use for file contents. */
export function toBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text))
}

export function bytesToBase64(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function fromBase64(b64: string): string {
  // Hosts wrap base64 at 60 or 76 characters.
  const binary = atob(b64.replace(/\s+/g, ''))
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/**
 * The ID Git gives a file with this text: SHA-1 of "blob <size>\0<bytes>". Comparing it with
 * a tree's entries tells what changed without downloading anything.
 */
export async function blobId(content: string | ArrayBuffer): Promise<string> {
  const body =
    typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content)
  const header = new TextEncoder().encode(`blob ${body.length}\0`)
  const bytes = new Uint8Array(header.length + body.length)
  bytes.set(header)
  bytes.set(body, header.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Encodes each segment of a file path for a URL, keeping the slashes. */
export const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')
