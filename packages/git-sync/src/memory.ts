import { blobId } from './encoding.ts'
import {
  ConflictError,
  NotFoundError,
  type BinaryFiles,
  type Remote,
  type TreeFiles,
} from './remote.ts'

/**
 * A repository in memory, for tests in this package and in apps. It refuses a commit whose
 * parent isn't the branch's head, as a real host does.
 */
export class MemoryRemote implements Remote {
  readonly host = 'github' as const
  readonly blobs = new Map<string, string>()
  readonly commits = new Map<string, TreeFiles>()
  readonly branches = new Map<string, string>()
  readonly bytes = new Map<string, ArrayBuffer>()
  private count = 0
  /** Runs before each commit lands, to simulate someone else pushing first. */
  beforeCommit: (() => Promise<void>) | null = null

  async info() {
    return {
      host: this.host,
      name: 'me/library',
      webUrl: 'https://example.test/me/library',
      defaultBranch: 'main',
      canPush: true,
      isPrivate: true,
    }
  }

  async head(branch: string) {
    return this.branches.get(branch) ?? null
  }

  async tree(commit: string) {
    const files = this.commits.get(commit)
    if (!files) throw new NotFoundError(`No commit ${commit}`)
    return new Map(files)
  }

  async readBlob(blob: string) {
    const text = this.blobs.get(blob)
    if (text === undefined) throw new NotFoundError(`No blob ${blob}`)
    return text
  }

  async commit({ branch, parent, changes }: Parameters<Remote['commit']>[0]) {
    const hook = this.beforeCommit
    this.beforeCommit = null
    if (hook) await hook()
    if ((this.branches.get(branch) ?? null) !== parent) throw new ConflictError('Branch moved')
    const files = new Map(parent ? this.commits.get(parent) : [])
    for (const c of changes) {
      if (c.content === null) files.delete(c.path)
      else {
        const id = await blobId(c.content)
        this.blobs.set(id, c.content)
        files.set(c.path, id)
      }
    }
    const id = `commit-${++this.count}`
    this.commits.set(id, files)
    this.branches.set(branch, id)
    return id
  }

  readonly binary: BinaryFiles = {
    maxBytes: 1000,
    list: async (commit) =>
      [...(await this.tree(commit))].map(([path, blob]) => ({
        path,
        blob,
        size: this.bytes.get(blob)?.byteLength ?? this.blobs.get(blob)?.length ?? 0,
      })),
    read: async (blob) => {
      const data = this.bytes.get(blob)
      if (!data) throw new NotFoundError(`No blob ${blob}`)
      return data
    },
    store: async (data) => {
      const id = await blobId(data)
      this.bytes.set(id, data)
      return id
    },
    add: async ({ branch, parent, files: added }) => {
      const hook = this.beforeCommit
      this.beforeCommit = null
      if (hook) await hook()
      if (this.branches.get(branch) !== parent) throw new ConflictError('Branch moved')
      const files = new Map(this.commits.get(parent))
      for (const { path, blob } of added) files.set(path, blob)
      const id = `commit-${++this.count}`
      this.commits.set(id, files)
      this.branches.set(branch, id)
      return id
    },
  }

  /** The text of every file on a branch. */
  async files(branch = 'main'): Promise<Record<string, string>> {
    const head = this.branches.get(branch)
    if (!head) return {}
    const out: Record<string, string> = {}
    for (const [path, blob] of this.commits.get(head)!) out[path] = this.blobs.get(blob)!
    return out
  }

  /** Commits straight to a branch, as another device or a person on the host's site would. */
  async push(changes: Record<string, string | null>, branch = 'main') {
    const parent = this.branches.get(branch) ?? null
    const files = parent ? this.commits.get(parent)! : new Map<string, string>()
    return this.commit({
      branch,
      parent,
      message: 'elsewhere',
      changes: Object.entries(changes).map(([path, content]) => ({
        path,
        content,
        previousBlob: files.get(path) ?? null,
      })),
    })
  }
}
