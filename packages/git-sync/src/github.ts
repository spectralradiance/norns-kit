import { blobId, bytesToBase64, encodePath, fromBase64, toBase64 } from './encoding.ts'
import { failure, READ_MS, requester, type Fetch } from './http.ts'
import { ConflictError, HostError, type Remote, type RepoInfo, type TreeFiles } from './remote.ts'

export interface GitHubOptions {
  owner: string
  repo: string
  token: string
  /** For GitHub Enterprise Server: "https://github.example.com/api/v3". */
  apiBase?: string
  fetch?: Fetch
}

/**
 * GitHub through its REST API (https://docs.github.com/rest/git). A commit is built with the
 * Git Data API: a tree on top of the parent's, a commit, then a fast-forward-only move of the
 * branch, which GitHub refuses (422) if someone pushed first.
 */
export function github(options: GitHubOptions): Remote {
  const { owner, repo, token, apiBase = 'https://api.github.com' } = options
  const base = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  const http = requester(
    'GitHub',
    { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    options.fetch,
  )

  /** Commits files onto `parent` and moves the branch to it. */
  const land = async (
    { branch, parent, message }: { branch: string; parent: string; message: string },
    files: { path: string; sha?: string | null; content?: string }[],
    signal?: AbortSignal,
  ): Promise<string> => {
    const parentCommit = await http.json<{ tree: { sha: string } }>(
      `${base}/git/commits/${parent}`,
      { signal },
    )
    const tree = await http.json<{ sha: string }>(`${base}/git/trees`, {
      method: 'POST',
      signal,
      body: JSON.stringify({
        base_tree: parentCommit.tree.sha,
        tree: files.map((f) => ({ mode: '100644', type: 'blob', ...f })),
      }),
    })
    const commit = await http.json<{ sha: string }>(`${base}/git/commits`, {
      method: 'POST',
      signal,
      body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }),
    })
    const res = await http.raw(`${base}/git/refs/heads/${encodePath(branch)}`, {
      method: 'PATCH',
      signal,
      body: JSON.stringify({ sha: commit.sha, force: false }),
    })
    // 422: "Update is not a fast forward", someone pushed first.
    if (res.status === 422) throw new ConflictError('Someone pushed to the repository first.')
    if (!res.ok) throw await failure('GitHub', res)
    return commit.sha
  }

  const entries = async (commit: string, signal?: AbortSignal) => {
    const r = await http.json<{
      tree: { path: string; type: string; sha: string; size?: number }[]
      truncated: boolean
    }>(`${base}/git/trees/${commit}?recursive=1`, { signal })
    if (r.truncated)
      throw new HostError('The repository has too many files for GitHub to list at once.', 200)
    return r.tree.filter((e) => e.type === 'blob')
  }

  return {
    host: 'github',

    async info(signal) {
      const r = await http.json<{
        full_name: string
        html_url: string
        default_branch: string
        private: boolean
        permissions?: { push?: boolean }
      }>(base, { signal })
      return {
        host: 'github',
        name: r.full_name,
        webUrl: r.html_url,
        defaultBranch: r.default_branch || 'main',
        canPush: r.permissions?.push ?? false,
        isPrivate: r.private,
      } satisfies RepoInfo
    },

    async head(branch, signal) {
      // 409 is GitHub's answer for an empty repository.
      const ref = await http.jsonOrNull<{ object: { sha: string } }>(
        `${base}/git/ref/heads/${encodePath(branch)}`,
        { signal },
        [409],
      )
      return ref?.object.sha ?? null
    },

    async tree(commit, signal) {
      return new Map((await entries(commit, signal)).map((e) => [e.path, e.sha])) as TreeFiles
    },

    binary: {
      // GitHub refuses files over 100 MB, and requests well under that.
      maxBytes: 20 * 1024 * 1024,
      async list(commit, signal) {
        return (await entries(commit, signal)).map((e) => ({
          path: e.path,
          blob: e.sha,
          size: e.size ?? 0,
        }))
      },
      read: (blob, signal) =>
        http.bytes(`${base}/git/blobs/${blob}`, {
          signal,
          headers: { Accept: 'application/vnd.github.raw+json' },
        }),
      async store(data, signal) {
        const r = await http.json<{ sha: string }>(`${base}/git/blobs`, {
          method: 'POST',
          signal,
          body: JSON.stringify({ content: bytesToBase64(data), encoding: 'base64' }),
        })
        return r.sha
      },
      add: ({ files, ...to }, signal) =>
        land(
          to,
          files.map((f) => ({ path: f.path, sha: f.blob })),
          signal,
        ),
    },

    async readBlob(blob, signal) {
      const r = await http.json<{ content: string; encoding: string }>(
        `${base}/git/blobs/${blob}`,
        { signal },
      )
      if (r.encoding !== 'base64')
        throw new HostError(`Unexpected blob encoding ${r.encoding}`, 200)
      return fromBase64(r.content)
    },

    batch: 100,

    // One GraphQL question for a hundred files: a first sync of a large library would otherwise
    // pass the number of requests GitHub allows in a minute.
    async readBlobs(blobs, signal) {
      const objects = blobs.map(
        (id, i) => `b${i}: object(oid: ${JSON.stringify(id)}) { ... on Blob { text isTruncated } }`,
      )
      const query = `query($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { ${objects.join(' ')} } }`
      const r = await http.json<{
        data?: {
          repository?: Record<string, { text?: string | null; isTruncated?: boolean } | null> | null
        } | null
      }>(`${apiBase.replace(/\/v3$/, '')}/graphql`, {
        method: 'POST',
        // A question, though a POST, so it gets no longer than any other download.
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(READ_MS)])
          : AbortSignal.timeout(READ_MS),
        body: JSON.stringify({ query, variables: { owner, repo } }),
      })
      const found = new Map<string, string>()
      for (const [i, id] of blobs.entries()) {
        const blob = r.data?.repository?.[`b${i}`]
        // GitHub guesses the text's encoding; the ID says whether it guessed right.
        if (typeof blob?.text === 'string' && !blob.isTruncated && (await blobId(blob.text)) === id)
          found.set(id, blob.text)
      }
      return found
    },

    async commit({ branch, parent, message, changes }, signal) {
      let rest = changes
      if (parent === null) {
        // The Git Data API doesn't work on an empty repository, so the first file goes in
        // through the contents API, which creates the branch.
        const first = rest.find((c) => c.content !== null)
        if (!first) throw new HostError('Nothing to commit to an empty repository.', 0)
        const res = await http.raw(`${base}/contents/${encodePath(first.path)}`, {
          method: 'PUT',
          signal,
          body: JSON.stringify({ message, branch, content: toBase64(first.content!) }),
        })
        if (res.status === 409 || res.status === 422)
          throw new ConflictError('Someone pushed to the repository first.')
        if (!res.ok) throw await failure('GitHub', res)
        parent = ((await res.json()) as { commit: { sha: string } }).commit.sha
        rest = rest.filter((c) => c !== first)
        if (rest.length === 0) return parent
      }

      return land(
        { branch, parent, message },
        rest.map((c) =>
          c.content === null ? { path: c.path, sha: null } : { path: c.path, content: c.content },
        ),
        signal,
      )
    },
  }
}
