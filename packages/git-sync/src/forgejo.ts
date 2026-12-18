import { fromBase64, toBase64 } from './encoding.ts'
import { failure, requester, type Fetch } from './http.ts'
import { ConflictError, HostError, type Remote, type RepoInfo, type TreeFiles } from './remote.ts'

export interface ForgejoOptions {
  /** "https://codeberg.org", or any Forgejo or Gitea instance. */
  origin: string
  owner: string
  repo: string
  token: string
  fetch?: Fetch
}

/**
 * Forgejo and Gitea (Codeberg runs Forgejo) through their shared REST API
 * (https://codeberg.org/api/swagger). One call changes several files, and each update or
 * delete carries the file's current blob ID, so a file someone else changed is refused.
 * Needs Gitea 1.20 / Forgejo 1.20 or later. A self-hosted instance must allow cross-origin
 * requests for the web app to reach it ([cors] ENABLED = true in app.ini).
 */
export function forgejo(options: ForgejoOptions): Remote {
  const { origin, owner, repo, token } = options
  const api = `${origin}/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const http = requester('The Git host', { Authorization: `token ${token}` }, options.fetch)

  async function head(branch: string, signal?: AbortSignal) {
    const b = await http.jsonOrNull<{ commit: { id: string } }>(
      `${api}/branches/${encodeURIComponent(branch)}`,
      { signal },
    )
    return b?.commit.id ?? null
  }

  return {
    host: 'forgejo',

    async info(signal) {
      const r = await http.json<{
        full_name: string
        html_url: string
        default_branch: string
        private: boolean
        permissions?: { push?: boolean }
      }>(api, { signal })
      return {
        host: 'forgejo',
        name: r.full_name,
        webUrl: r.html_url,
        defaultBranch: r.default_branch || 'main',
        canPush: r.permissions?.push ?? false,
        isPrivate: r.private,
      } satisfies RepoInfo
    },

    head,

    async tree(commit, signal) {
      const files: TreeFiles = new Map()
      for (let page = 1; ; page++) {
        const r = await http.json<{
          tree: { path: string; type: string; sha: string }[] | null
          truncated: boolean
        }>(`${api}/git/trees/${commit}?recursive=true&per_page=1000&page=${page}`, { signal })
        const entries = r.tree ?? []
        for (const e of entries) if (e.type === 'blob') files.set(e.path, e.sha)
        if (!r.truncated || entries.length === 0) return files
      }
    },

    async readBlob(blob, signal) {
      const r = await http.json<{ content: string | null; encoding: string }>(
        `${api}/git/blobs/${blob}`,
        { signal },
      )
      if (r.encoding !== 'base64')
        throw new HostError(`Unexpected blob encoding ${r.encoding}`, 200)
      return fromBase64(r.content ?? '')
    },

    async commit({ branch, parent, message, changes }, signal) {
      // Per-file checks miss a push that only added other files; check the branch as well.
      if ((await head(branch, signal)) !== parent)
        throw new ConflictError('Someone pushed to the repository first.')
      const res = await http.raw(`${api}/contents`, {
        method: 'POST',
        signal,
        body: JSON.stringify({
          branch,
          message,
          files: changes.map((c) =>
            c.content === null
              ? { operation: 'delete', path: c.path, sha: c.previousBlob }
              : c.previousBlob
                ? {
                    operation: 'update',
                    path: c.path,
                    sha: c.previousBlob,
                    content: toBase64(c.content),
                  }
                : { operation: 'create', path: c.path, content: toBase64(c.content) },
          ),
        }),
      })
      // 409 / 422: a file's blob ID no longer matches, or it already exists.
      if (res.status === 409 || res.status === 422)
        throw new ConflictError('Someone pushed to the repository first.')
      if (!res.ok) throw await failure('The Git host', res)
      return ((await res.json()) as { commit: { sha: string } }).commit.sha
    },
  }
}
