import { blobId } from './encoding.ts'
import {
  AuthError,
  ConflictError,
  NotFoundError,
  SyncError,
  type FileChange,
  type Remote,
  type TreeFiles,
} from './remote.ts'

/**
 * What both sides agreed on after the last sync: its commit and each file's blob ID. The app
 * stores it on the device (it isn't secret) and passes it to the next sync.
 */
export interface SyncBase {
  commit: string | null
  files: Record<string, string>
}

export const EMPTY_BASE: SyncBase = { commit: null, files: {} }

/** The app's own copy of the files. */
export interface LocalFiles {
  /** Every file to sync and its text. */
  read(): Promise<Map<string, string>>
  /** Writes pulled and merged files; null deletes. */
  apply(changes: { path: string; content: string | null }[]): Promise<void>
}

export interface MergeInput {
  path: string
  /** The file at the last sync, or null if it didn't exist then. */
  base: string | null
  /** This device's version, or null if deleted here. */
  ours: string | null
  /** The repository's version, or null if deleted there. */
  theirs: string | null
}

export interface MergeOutput<C> {
  /** The merged file, or null to delete it. */
  content: string | null
  /** What the app had to decide, for the user to review. */
  conflicts?: C[]
}

/** Combines two edits of one file. Each app knows its own file format; this package doesn't. */
export type Merge<C> = (input: MergeInput) => MergeOutput<C> | Promise<MergeOutput<C>>

export interface SyncOptions<C> {
  remote: Remote
  branch: string
  local: LocalFiles
  base: SyncBase
  /** Which repository paths are the app's; others (a README, say) are left alone. */
  include: (path: string) => boolean
  merge: Merge<C>
  message: string
  /** Times to pull and retry when someone pushes between our pull and our push. */
  attempts?: number
  signal?: AbortSignal
  /** Called as files arrive from the repository, to show how far a long download is. */
  onProgress?: (done: number, total: number) => void
}

export interface SyncResult<C> {
  base: SyncBase
  /** Files that came from the repository. */
  pulled: string[]
  /** Files sent to the repository. */
  pushed: string[]
  /** Files changed on both sides, and what merging them decided. */
  merged: { path: string; conflicts: C[] }[]
}

/** Enough to hide the wait for each reply, and well under what hosts allow at once. */
const DOWNLOADS = 8
const BATCHES = 4

/** Losing fewer files than this is an everyday deletion, however few there are. */
const MANY = 20

/**
 * How many of the files that were on both sides have gone from one, if that is most of them; or 0.
 * Far likelier storage that was cleared than that many deletions between two syncs. A file that is
 * there under another name was moved, and isn't gone.
 */
function mostGone(base: Map<string, string>, from: TreeFiles, other: TreeFiles): number {
  const contents = new Set(from.values())
  let shared = 0
  let gone = 0
  for (const [path, blob] of base) {
    if (!other.has(path)) continue
    shared++
    if (!from.has(path) && !contents.has(blob)) gone++
  }
  return gone >= MANY && gone > shared / 2 ? gone : 0
}

/** The text of each blob, by its ID. The first failure stops the rest and is thrown. */
async function readBlobs(
  remote: Remote,
  wanted: { blob: string | null; path: string; base?: boolean }[],
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, string>> {
  const texts = new Map<string, string>()
  // By blob; one that is also someone's current text must be there, whatever its other use.
  const byBlob = new Map<string, { blob: string; path: string; base?: boolean }>()
  for (const { blob, path, base } of wanted)
    if (blob !== null && (!byBlob.has(blob) || !base)) byBlob.set(blob, { blob, path, base })
  const total = byBlob.size
  const progress = () => onProgress?.(texts.size, total)
  if (total) progress()

  const { batch = 0 } = remote
  // Not worth it for a file or two.
  if (remote.readBlobs && batch && total > DOWNLOADS) {
    const ids = [...byBlob.keys()]
    const batches: string[][] = []
    for (let i = 0; i < ids.length; i += batch) batches.push(ids.slice(i, i + batch))
    const fetchBatches = async () => {
      for (let next = batches.shift(); next !== undefined; next = batches.shift())
        try {
          for (const [id, text] of await remote.readBlobs!(next, signal)) texts.set(id, text)
          progress()
        } catch (e) {
          // Whatever a batch didn't bring is read one by one below, which says what is wrong.
          if (e instanceof AuthError || signal?.aborted) {
            batches.length = 0
            throw e
          }
        }
    }
    await Promise.all(Array.from({ length: BATCHES }, fetchBatches))
  }

  const queue = [...byBlob.values()].filter(({ blob }) => !texts.has(blob))
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift())
      try {
        texts.set(next.blob, await remote.readBlob(next.blob, signal, next.path))
        progress()
      } catch (e) {
        // A drive forgets old versions in time. The two sides then merge as if both were new.
        if (next.base && e instanceof NotFoundError) continue
        queue.length = 0
        throw e
      }
  }
  await Promise.all(Array.from({ length: Math.min(DOWNLOADS, queue.length) }, worker))
  return texts
}

/**
 * One round of sync: pull what changed in the repository, merge files changed on both sides,
 * and push what changed here as one commit. Files are compared by blob ID, so only changed
 * files are downloaded.
 *
 * The app should hold its own writes while this runs; changes made meanwhile are picked up
 * by the next sync.
 */
export async function sync<C>(options: SyncOptions<C>): Promise<SyncResult<C>> {
  const { remote, branch, local, base, include, merge, message, signal } = options
  const attempts = options.attempts ?? 3
  const fileId = (text: string) => remote.fileId?.(text) ?? blobId(text)
  const baseFiles = new Map(Object.entries(base.files))
  const pulled = new Set<string>()
  const merged = new Map<string, C[]>()

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const head = await remote.head(branch, signal)
    if (head === null && base.commit !== null && baseFiles.size > 0)
      // Deleting every local file to match would be the wrong call; ask the user instead.
      throw new SyncError(
        remote.host === 'dropbox' || remote.host === 'googledrive'
          ? 'The synced folder is empty or gone. Your files here are untouched. Restore it, or disconnect and connect again to send them.'
          : `The branch “${branch}” is gone from the repository. Reconnect to start syncing again.`,
      )
    let remoteFiles: TreeFiles
    if (head === null) remoteFiles = new Map()
    else if (head === base.commit) remoteFiles = new Map(baseFiles)
    else remoteFiles = new Map([...(await remote.tree(head, signal))].filter(([p]) => include(p)))

    const localTexts = new Map([...(await local.read())].filter(([p]) => include(p)))
    if (localTexts.size === 0 && baseFiles.size > 0 && remoteFiles.size > 0)
      // Far likelier a folder that isn't there than every file deleted at once.
      throw new SyncError(
        'None of the synced files are on this device any more, so nothing was synced or deleted. Put them back, or disconnect and connect again to download them.',
      )
    const localBlobs = new Map<string, string>()
    for (const [p, text] of localTexts) localBlobs.set(p, await fileId(text))

    const goneHere = mostGone(baseFiles, localBlobs, remoteFiles)
    if (goneHere)
      throw new SyncError(
        `Most of the synced files (${goneHere}) are missing from this device, so nothing was synced or deleted. Put them back, or disconnect and connect again to download them.`,
      )
    const goneThere = mostGone(baseFiles, remoteFiles, localBlobs)
    if (goneThere)
      throw new SyncError(
        `Most of the synced files (${goneThere}) were deleted from the repository or folder this syncs with, so nothing was synced or deleted here. To send this device’s copies back, disconnect and connect again.`,
      )

    const paths = new Set([...baseFiles.keys(), ...localBlobs.keys(), ...remoteFiles.keys()])
    const toApply: { path: string; content: string | null }[] = []
    const toPush: FileChange[] = []
    const changed = [...paths].toSorted().flatMap((path) => {
      const b = baseFiles.get(path) ?? null
      const l = localBlobs.get(path) ?? null
      const r = remoteFiles.get(path) ?? null
      return l === r ? [] : [{ path, b, l, r }]
    })
    // Everything the loop below reads, downloaded first and several at a time.
    const texts = await readBlobs(
      remote,
      changed.flatMap(({ path, b, l, r }) => {
        const theirs = { blob: r, path }
        return l === b ? [theirs] : r === b ? [] : [{ blob: b, path, base: true }, theirs]
      }),
      signal,
      options.onProgress,
    )
    const read = (blob: string | null) => (blob === null ? null : (texts.get(blob) ?? null))

    for (const { path, b, l, r } of changed) {
      if (l === b) {
        toApply.push({ path, content: read(r) })
        pulled.add(path)
      } else if (r === b) {
        toPush.push({ path, content: localTexts.get(path) ?? null, previousBlob: r })
      } else {
        const ours = localTexts.get(path) ?? null
        const out = await merge({ path, base: read(b), ours, theirs: read(r) })
        merged.set(path, out.conflicts ?? [])
        if (out.content !== ours) toApply.push({ path, content: out.content })
        const outBlob = out.content === null ? null : await fileId(out.content)
        if (outBlob !== r) toPush.push({ path, content: out.content, previousBlob: r })
      }
    }

    // Local first: if the push then loses a race, the next attempt starts from here.
    if (toApply.length) await local.apply(toApply)

    let commit = head
    if (toPush.length) {
      try {
        commit = await remote.commit({ branch, parent: head, message, changes: toPush }, signal)
      } catch (e) {
        if (e instanceof ConflictError && attempt < attempts) continue
        throw e
      }
    }

    const files = new Map(remoteFiles)
    for (const c of toPush)
      if (c.content === null) files.delete(c.path)
      else files.set(c.path, await fileId(c.content))
    return {
      base: { commit, files: Object.fromEntries(files) },
      pulled: [...pulled],
      pushed: toPush.map((c) => c.path),
      merged: [...merged].map(([path, conflicts]) => ({ path, conflicts })),
    }
  }
  throw new ConflictError('The repository kept changing while syncing. Try again shortly.')
}
