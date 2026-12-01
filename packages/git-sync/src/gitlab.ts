import { failure, hostMessage, requester, type Fetch } from './http.ts'
import { ConflictError, type Remote, type RepoInfo, type TreeFiles } from './remote.ts'

export interface GitLabOptions {
  /** "https://gitlab.com", or a self-managed instance. */
  origin?: string
  /** "group/subgroup/project". */
  path: string
  token: string
  fetch?: Fetch
}

/** Developer access, the least that can push. */
const DEVELOPER = 30

/**
 * GitLab through its REST API (https://docs.gitlab.com/api/commits/). One API call makes a
 * commit with several file actions. GitLab has no "only if the branch is still at X" option,
 * so the branch is checked just before committing; a push landing in the second between is
 * the one race this host leaves open.
 */
export function gitlab(options: GitLabOptions): Remote {
  const { origin = 'https://gitlab.com', path, token } = options
  const api = `${origin}/api/v4/projects/${encodeURIComponent(path)}`
  const http = requester('GitLab', { Authorization: `Bearer ${token}` }, options.fetch)

  async function head(branch: string, signal?: AbortSignal) {
    const b = await http.jsonOrNull<{ commit: { id: string } }>(
      `${api}/repository/branches/${encodeURIComponent(branch)}`,
      { signal },
    )
    return b?.commit.id ?? null
  }

  return {
    host: 'gitlab',

    async info(signal) {
      const r = await http.json<{
        path_with_namespace: string
        web_url: string
        default_branch: string | null
        visibility: string
        permissions?: {
          project_access?: { access_level: number } | null
          group_access?: { access_level: number } | null
        }
      }>(api, { signal })
      const level = Math.max(
        r.permissions?.project_access?.access_level ?? 0,
        r.permissions?.group_access?.access_level ?? 0,
      )
      return {
        host: 'gitlab',
        name: r.path_with_namespace,
        webUrl: r.web_url,
        defaultBranch: r.default_branch || 'main',
        canPush: level >= DEVELOPER,
        isPrivate: r.visibility !== 'public',
      } satisfies RepoInfo
    },

    head,

    async tree(commit, signal) {
      const files: TreeFiles = new Map()
      const perPage = 100
      // Keyset pagination: each page's Link header names the next one.
      let url: string | null =
        `${api}/repository/tree?ref=${commit}&recursive=true&per_page=${perPage}&pagination=keyset`
      while (url) {
        const res: Response = await http.raw(url, { signal })
        if (!res.ok) throw await failure('GitLab', res)
        const page = (await res.json()) as { path: string; type: string; id: string }[]
        for (const e of page) if (e.type === 'blob') files.set(e.path, e.id)
        url = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') ?? '')?.[1] ?? null
      }
      return files
    },

    readBlob(blob, signal) {
      return http.text(`${api}/repository/blobs/${blob}/raw`, { signal })
    },

    async commit({ branch, parent, message, changes }, signal) {
      if ((await head(branch, signal)) !== parent)
        throw new ConflictError('Someone pushed to the repository first.')
      const res = await http.raw(`${api}/repository/commits`, {
        method: 'POST',
        signal,
        body: JSON.stringify({
          branch,
          commit_message: message,
          actions: changes.map((c) =>
            c.content === null
              ? { action: 'delete', file_path: c.path }
              : {
                  action: c.previousBlob ? 'update' : 'create',
                  file_path: c.path,
                  content: c.content,
                  encoding: 'text',
                },
          ),
        }),
      })
      // 400 with "already exists" or "doesn't exist": the files moved under us.
      if (res.status === 400 && /exist/i.test(await hostMessage(res)))
        throw new ConflictError('Someone pushed to the repository first.')
      if (!res.ok) throw await failure('GitLab', res)
      return ((await res.json()) as { id: string }).id
    },
  }
}
