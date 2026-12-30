import { blobId } from './encoding.ts'
import { HostError, AuthError, NotFoundError } from './remote.ts'

/** A file in a cloud drive, as its listing gives it. */
export interface DriveFile {
  /** The drive's own checksum of the text; plays the part of a Git blob ID. */
  hash: string
  /** What reads or changes this exact version: Dropbox's rev, Google's file ID. */
  ref: string
}

export type Listing = Map<string, DriveFile>

/**
 * A cloud drive has no commits, so a listing stands in for one: its ID is a hash of every path
 * and checksum. An empty folder counts as no commit, so that a folder someone emptied or
 * deleted stops sync instead of deleting the files on each device.
 */
export async function listingId(files: Listing): Promise<string | null> {
  if (!files.size) return null
  const lines = [...files].map(([path, file]) => `${path}\0${file.hash}`).toSorted()
  return `listing-${await blobId(lines.join('\n'))}`
}

/** Runs `work` on each item, a few at a time. The first failure stops the rest and is thrown. */
export async function eachOf<T>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items]
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift())
      try {
        await work(item)
      } catch (e) {
        queue.length = 0
        throw e
      }
  }
  // Every worker finishes before this returns, so nothing is still writing during a retry.
  const ends = await Promise.allSettled(Array.from({ length: atOnce }, worker))
  const failed = ends.find((end) => end.status === 'rejected')
  if (failed) throw failed.reason
}

/** Reads text without dropping a byte order mark, which would look like an edit. */
export async function exactText(res: Response): Promise<string> {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer())
}

export function driveFailure(name: string, status: number, message: string): Error {
  if (status === 401) return new AuthError(`The ${name} sign-in has ended.`)
  if (status === 403) return new AuthError(`${name} doesn’t allow this (${message}).`)
  if (status === 404) return new NotFoundError(`${name} found nothing there (${message}).`)
  return new HostError(`${name} answered ${status}: ${message}`, status)
}
