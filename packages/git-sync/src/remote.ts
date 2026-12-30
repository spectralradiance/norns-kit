/**
 * What sync needs from a Git host. Each host's REST API implements it (github.ts, gitlab.ts,
 * forgejo.ts); a real-Git implementation can follow for installed apps. The repository stays
 * ordinary Git either way, so the user can clone it or move it to another host at any time.
 */

export type GitHostKind = 'github' | 'gitlab' | 'forgejo'
/** A Git host, or a cloud drive whose folder stands in for a repository (drive.ts). */
export type HostKind = GitHostKind | 'dropbox' | 'googledrive'

export interface RepoInfo {
  host: HostKind
  /** "owner/repo", or "group/subgroup/repo" on GitLab. */
  name: string
  webUrl: string
  /** The branch new repositories get; GitLab reports none for an empty one, so "main". */
  defaultBranch: string
  canPush: boolean
  isPrivate: boolean
}

/** Path → Git blob ID, for the files in one commit. */
export type TreeFiles = Map<string, string>

export interface FileChange {
  path: string
  /** The new text, or null to delete the file. */
  content: string | null
  /** The file's blob ID in the parent commit, or null if it isn't there. */
  previousBlob: string | null
}

export interface CommitInput {
  branch: string
  /** The commit these changes build on, or null for an empty repository. */
  parent: string | null
  message: string
  changes: FileChange[]
}

/** A file in a commit, with its size in bytes. */
export interface StoredFile {
  path: string
  blob: string
  size: number
}

/**
 * Files of any kind, which `sync` leaves alone as it holds and merges text. They're kept beside the
 * text, one way at a time, so an app can hold only some of them on a device.
 */
export interface BinaryFiles {
  /** The most bytes one stored file may have. Cut a longer one into parts. */
  readonly maxBytes: number
  list(commit: string, signal?: AbortSignal): Promise<StoredFile[]>
  read(blob: string, signal?: AbortSignal): Promise<ArrayBuffer>
  /** Sends a file's contents and gives their ID. In no commit until `add`. */
  store(data: ArrayBuffer, signal?: AbortSignal): Promise<string>
  /** Commits stored contents under these paths. Throws ConflictError as `commit` does. */
  add(
    input: {
      branch: string
      parent: string
      message: string
      files: Pick<StoredFile, 'path' | 'blob'>[]
    },
    signal?: AbortSignal,
  ): Promise<string>
}

export interface Remote {
  /** Missing where only text is supported so far. */
  readonly binary?: BinaryFiles
  readonly host: HostKind
  info(signal?: AbortSignal): Promise<RepoInfo>
  /** The branch's latest commit, or null if it has none yet (an empty repository). */
  head(branch: string, signal?: AbortSignal): Promise<string | null>
  /** Every file in a commit. */
  tree(commit: string, signal?: AbortSignal): Promise<TreeFiles>
  readBlob(blob: string, signal?: AbortSignal, path?: string): Promise<string>
  /**
   * Many blobs in few requests, by ID, for hosts that can. A blob it couldn't get is left out,
   * and read with `readBlob` instead. At most `batch` are asked for at once.
   */
  readonly batch?: number
  readBlobs?(blobs: string[], signal?: AbortSignal): Promise<Map<string, string>>
  /** The ID this remote gives a file with this text. Leave it out for Git's own blob ID. */
  fileId?(text: string): Promise<string>
  /**
   * Commits the changes on top of `parent` and moves the branch to it. Throws ConflictError
   * if the branch has moved past `parent` (or a file changed under us), so the caller can
   * pull and try again. Returns the new commit's ID.
   */
  commit(input: CommitInput, signal?: AbortSignal): Promise<string>
}

/** Base class, so an app can catch every sync failure in one place. */
export class SyncError extends Error {}

/** The token is missing, wrong, expired, or lacks the permission asked for. */
export class AuthError extends SyncError {}

/** Someone pushed first. Pull and try again. */
export class ConflictError extends SyncError {}

/** No such repository or branch, or the token can't see it. */
export class NotFoundError extends SyncError {}

/** Anything else the host answered: rate limits, outages, unexpected replies. */
export class HostError extends SyncError {
  readonly status: number
  /** Seconds to leave the host alone, when it said it has been asked too much. */
  readonly retryAfter?: number
  constructor(message: string, status: number, retryAfter?: number) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
  }
}
