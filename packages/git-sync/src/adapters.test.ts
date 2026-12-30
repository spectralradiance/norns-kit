import { describe, expect, it, vi } from 'vitest'
import { blobId, toBase64 } from './encoding.ts'
import { fakeFetch, json } from './fakeFetch.ts'
import { forgejo } from './forgejo.ts'
import { github } from './github.ts'
import { gitlab } from './gitlab.ts'
import { AuthError, ConflictError, NotFoundError } from './remote.ts'

const GH = 'https://api.github.com/repos/me/library'

const githubRemote = (routes: Parameters<typeof fakeFetch>[0]) => {
  const f = fakeFetch(routes)
  return {
    remote: github({ owner: 'me', repo: 'library', token: 'tok', fetch: f.fetch }),
    calls: f.calls,
  }
}

describe('GitHub', () => {
  it('reads repository info with the token as a bearer header', async () => {
    const { remote: r, calls } = githubRemote({
      [`GET ${GH}`]: () =>
        json({
          full_name: 'me/library',
          html_url: 'https://github.com/me/library',
          default_branch: 'main',
          private: true,
          permissions: { push: true },
        }),
    })
    expect(await r.info()).toEqual({
      host: 'github',
      name: 'me/library',
      webUrl: 'https://github.com/me/library',
      defaultBranch: 'main',
      canPush: true,
      isPrivate: true,
    })
    expect(calls[0]?.headers.authorization).toBe('Bearer tok')
  })

  it('reports an empty repository as having no head', async () => {
    const { remote: r } = githubRemote({
      [`GET ${GH}/git/ref/heads/main`]: () => json({ message: 'Git Repository is empty.' }, 409),
    })
    expect(await r.head('main')).toBeNull()
  })

  it('reads many files in one request, leaving out any that came back wrong', async () => {
    const [one, two, three] = await Promise.all(['one', 'zwei', 'three'].map(blobId))
    const { remote: r, calls } = githubRemote({
      'POST https://api.github.com/graphql': () =>
        json({
          data: {
            repository: {
              b0: { text: 'one', isTruncated: false },
              b1: { text: 'garbled', isTruncated: false },
              b2: { text: 'three', isTruncated: true },
            },
          },
        }),
    })
    expect(await r.readBlobs!([one!, two!, three!])).toEqual(new Map([[one, 'one']]))
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toMatchObject({ variables: { owner: 'me', repo: 'library' } })
  })

  it('stores, commits and reads files of any kind', async () => {
    const data = new Uint8Array([0, 255, 128, 7]).buffer
    const { remote: r, calls } = githubRemote({
      [`POST ${GH}/git/blobs`]: () => json({ sha: 'b9' }, 201),
      [`GET ${GH}/git/blobs/b9`]: () => new Response(data),
      [`GET ${GH}/git/commits/c1`]: () => json({ tree: { sha: 't1' } }),
      [`POST ${GH}/git/trees`]: () => json({ sha: 't2' }),
      [`POST ${GH}/git/commits`]: () => json({ sha: 'c2' }),
      [`PATCH ${GH}/git/refs/heads/main`]: () => json({}),
    })
    const { binary } = r
    expect(await binary!.store(data)).toBe('b9')
    expect(calls[0]?.body).toEqual({ content: 'AP+ABw==', encoding: 'base64' })
    expect(new Uint8Array(await binary!.read('b9'))).toEqual(new Uint8Array(data))
    const files = [{ path: 'books/a.epub', blob: 'b9' }]
    expect(await binary!.add({ branch: 'main', parent: 'c1', message: 'm', files })).toBe('c2')
    expect(calls[3]?.body).toEqual({
      base_tree: 't1',
      tree: [{ path: 'books/a.epub', mode: '100644', type: 'blob', sha: 'b9' }],
    })
  })

  it('tells “slow down” from “not allowed”', async () => {
    const answer = (message: string, headers?: Record<string, string>) =>
      githubRemote({
        [`GET ${GH}/git/ref/heads/main`]: () => json({ message }, 403, headers),
      }).remote.head('main')
    await expect(answer('No access')).rejects.toBeInstanceOf(AuthError)
    await expect(answer('Wait', { 'retry-after': '30' })).rejects.toMatchObject({ retryAfter: 30 })
    await expect(
      answer('You have exceeded a secondary rate limit', { 'x-ratelimit-remaining': '4000' }),
    ).rejects.toMatchObject({ retryAfter: 60 })
  })

  it('gives up on a host that never answers', async () => {
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort(new DOMException('late', 'TimeoutError')))
    try {
      const r = github({
        owner: 'me',
        repo: 'library',
        token: 'tok',
        fetch: (_, init) => Promise.reject(init!.signal!.reason as Error),
      })
      await expect(r.head('main')).rejects.toThrow('GitHub didn’t answer in time')
    } finally {
      timeout.mockRestore()
    }
  })

  it('lists files, skipping folders', async () => {
    const { remote: r } = githubRemote({
      [`GET ${GH}/git/trees/c1`]: () =>
        json({
          truncated: false,
          tree: [
            { path: 'items', type: 'tree', sha: 't' },
            { path: 'items/1.json', type: 'blob', sha: 'b1' },
          ],
        }),
    })
    expect(await r.tree('c1')).toEqual(new Map([['items/1.json', 'b1']]))
  })

  it('commits a tree on the parent and fast-forwards the branch', async () => {
    const { remote: r, calls } = githubRemote({
      [`GET ${GH}/git/commits/p1`]: () => json({ tree: { sha: 'tree0' } }),
      [`POST ${GH}/git/trees`]: () => json({ sha: 'tree1' }),
      [`POST ${GH}/git/commits`]: () => json({ sha: 'c2' }),
      [`PATCH ${GH}/git/refs/heads/main`]: () => json({ object: { sha: 'c2' } }),
    })
    const id = await r.commit({
      branch: 'main',
      parent: 'p1',
      message: 'Sync',
      changes: [
        { path: 'items/1.json', content: '{}', previousBlob: 'b1' },
        { path: 'items/2.json', content: null, previousBlob: 'b2' },
      ],
    })
    expect(id).toBe('c2')
    expect(calls[1]?.body).toEqual({
      base_tree: 'tree0',
      tree: [
        { path: 'items/1.json', mode: '100644', type: 'blob', content: '{}' },
        { path: 'items/2.json', mode: '100644', type: 'blob', sha: null },
      ],
    })
    expect(calls[2]?.body).toEqual({ message: 'Sync', tree: 'tree1', parents: ['p1'] })
    expect(calls[3]?.body).toEqual({ sha: 'c2', force: false })
  })

  it('turns a refused fast-forward into ConflictError', async () => {
    const { remote: r } = githubRemote({
      [`GET ${GH}/git/commits/p1`]: () => json({ tree: { sha: 'tree0' } }),
      [`POST ${GH}/git/trees`]: () => json({ sha: 'tree1' }),
      [`POST ${GH}/git/commits`]: () => json({ sha: 'c2' }),
      [`PATCH ${GH}/git/refs/heads/main`]: () =>
        json({ message: 'Update is not a fast forward' }, 422),
    })
    await expect(
      r.commit({
        branch: 'main',
        parent: 'p1',
        message: 'm',
        changes: [{ path: 'a', content: 'x', previousBlob: null }],
      }),
    ).rejects.toThrow(ConflictError)
  })

  it('starts an empty repository through the contents API', async () => {
    const { remote: r, calls } = githubRemote({
      [`PUT ${GH}/contents/items/1.json`]: () => json({ commit: { sha: 'c1' } }, 201),
      [`GET ${GH}/git/commits/c1`]: () => json({ tree: { sha: 'tree1' } }),
      [`POST ${GH}/git/trees`]: () => json({ sha: 'tree2' }),
      [`POST ${GH}/git/commits`]: () => json({ sha: 'c2' }),
      [`PATCH ${GH}/git/refs/heads/main`]: () => json({}),
    })
    const id = await r.commit({
      branch: 'main',
      parent: null,
      message: 'First sync',
      changes: [
        { path: 'items/1.json', content: 'one', previousBlob: null },
        { path: 'items/2.json', content: 'two', previousBlob: null },
      ],
    })
    expect(id).toBe('c2')
    expect(calls[0]?.body).toEqual({
      message: 'First sync',
      branch: 'main',
      content: toBase64('one'),
    })
  })

  it('reads a blob and names auth and missing-repo failures', async () => {
    const { remote: r } = githubRemote({
      [`GET ${GH}/git/blobs/b1`]: () => json({ content: toBase64('héllo'), encoding: 'base64' }),
      [`GET ${GH}/git/blobs/bad`]: () => json({ message: 'Bad credentials' }, 401),
      [`GET ${GH}/git/blobs/gone`]: () => json({ message: 'Not Found' }, 404),
    })
    expect(await r.readBlob('b1')).toBe('héllo')
    await expect(r.readBlob('bad')).rejects.toThrow(AuthError)
    await expect(r.readBlob('gone')).rejects.toThrow(NotFoundError)
  })
})

const GL = 'https://gitlab.com/api/v4/projects/group%2Fsub%2Flibrary'

describe('GitLab', () => {
  it('works out push rights from the access level', async () => {
    const f = fakeFetch({
      [`GET ${GL}`]: () =>
        json({
          path_with_namespace: 'group/sub/library',
          web_url: 'https://gitlab.com/group/sub/library',
          default_branch: null,
          visibility: 'private',
          permissions: { project_access: null, group_access: { access_level: 30 } },
        }),
    })
    const info = await gitlab({ path: 'group/sub/library', token: 't', fetch: f.fetch }).info()
    expect(info).toMatchObject({ defaultBranch: 'main', canPush: true, isPrivate: true })
  })

  it('follows the Link header through every page of the tree', async () => {
    const next = `${GL}/repository/tree?page_token=abc`
    const f = fakeFetch({
      [`GET ${GL}/repository/tree?ref=c1`]: () =>
        json([{ path: 'items/1.json', type: 'blob', id: 'b1' }], 200, {
          link: `<${next}>; rel="next"`,
        }),
      [`GET ${next}`]: () =>
        json([
          { path: 'items/2.json', type: 'blob', id: 'b2' },
          { path: 'items', type: 'tree', id: 't' },
        ]),
    })
    const files = await gitlab({ path: 'group/sub/library', token: 't', fetch: f.fetch }).tree('c1')
    expect(files).toEqual(
      new Map([
        ['items/1.json', 'b1'],
        ['items/2.json', 'b2'],
      ]),
    )
  })

  it('commits several actions after checking the branch', async () => {
    const f = fakeFetch({
      [`GET ${GL}/repository/branches/main`]: () => json({ commit: { id: 'p1' } }),
      [`POST ${GL}/repository/commits`]: () => json({ id: 'c2' }, 201),
    })
    const r = gitlab({ path: 'group/sub/library', token: 't', fetch: f.fetch })
    const id = await r.commit({
      branch: 'main',
      parent: 'p1',
      message: 'Sync',
      changes: [
        { path: 'a', content: 'new', previousBlob: null },
        { path: 'b', content: 'changed', previousBlob: 'x' },
        { path: 'c', content: null, previousBlob: 'y' },
      ],
    })
    expect(id).toBe('c2')
    expect(f.calls[1]?.body).toEqual({
      branch: 'main',
      commit_message: 'Sync',
      actions: [
        { action: 'create', file_path: 'a', content: 'new', encoding: 'text' },
        { action: 'update', file_path: 'b', content: 'changed', encoding: 'text' },
        { action: 'delete', file_path: 'c' },
      ],
    })
  })

  it('refuses to commit when the branch has moved', async () => {
    const f = fakeFetch({
      [`GET ${GL}/repository/branches/main`]: () => json({ commit: { id: 'p2' } }),
    })
    const r = gitlab({ path: 'group/sub/library', token: 't', fetch: f.fetch })
    await expect(
      r.commit({ branch: 'main', parent: 'p1', message: 'm', changes: [] }),
    ).rejects.toThrow(ConflictError)
  })
})

const FJ = 'https://codeberg.org/api/v1/repos/me/library'

describe('Forgejo and Gitea', () => {
  it('sends the token the way Gitea expects', async () => {
    const f = fakeFetch({ [`GET ${FJ}/branches/main`]: () => json({ commit: { id: 'p1' } }) })
    const r = forgejo({
      origin: 'https://codeberg.org',
      owner: 'me',
      repo: 'library',
      token: 'tok',
      fetch: f.fetch,
    })
    expect(await r.head('main')).toBe('p1')
    expect(f.calls[0]?.headers.authorization).toBe('token tok')
  })

  it('pages through a truncated tree', async () => {
    const f = fakeFetch({
      [`GET ${FJ}/git/trees/c1?recursive=true&per_page=1000&page=1`]: () =>
        json({ tree: [{ path: 'items/1.json', type: 'blob', sha: 'b1' }], truncated: true }),
      [`GET ${FJ}/git/trees/c1?recursive=true&per_page=1000&page=2`]: () =>
        json({ tree: [{ path: 'items/2.json', type: 'blob', sha: 'b2' }], truncated: false }),
    })
    const r = forgejo({
      origin: 'https://codeberg.org',
      owner: 'me',
      repo: 'library',
      token: 't',
      fetch: f.fetch,
    })
    expect([...(await r.tree('c1')).keys()]).toEqual(['items/1.json', 'items/2.json'])
  })

  it('commits files with their previous blob IDs, and maps a stale one to ConflictError', async () => {
    let status = 201
    const f = fakeFetch({
      [`GET ${FJ}/branches/main`]: () => json({ commit: { id: 'p1' } }),
      [`POST ${FJ}/contents`]: () =>
        json(
          status === 201 ? { commit: { sha: 'c2' } } : { message: 'sha does not match' },
          status,
        ),
    })
    const r = forgejo({
      origin: 'https://codeberg.org',
      owner: 'me',
      repo: 'library',
      token: 't',
      fetch: f.fetch,
    })
    const input = {
      branch: 'main',
      parent: 'p1',
      message: 'Sync',
      changes: [
        { path: 'a', content: 'new', previousBlob: null },
        { path: 'b', content: 'changed', previousBlob: 'x' },
        { path: 'c', content: null, previousBlob: 'y' },
      ],
    }
    expect(await r.commit(input)).toBe('c2')
    expect(f.calls[1]?.body).toEqual({
      branch: 'main',
      message: 'Sync',
      files: [
        { operation: 'create', path: 'a', content: toBase64('new') },
        { operation: 'update', path: 'b', sha: 'x', content: toBase64('changed') },
        { operation: 'delete', path: 'c', sha: 'y' },
      ],
    })
    status = 409
    await expect(r.commit(input)).rejects.toThrow(ConflictError)
  })

  it('decodes blobs', async () => {
    const f = fakeFetch({
      [`GET ${FJ}/git/blobs/b1`]: () => json({ content: toBase64('ok'), encoding: 'base64' }),
    })
    const r = forgejo({
      origin: 'https://codeberg.org',
      owner: 'me',
      repo: 'library',
      token: 't',
      fetch: f.fetch,
    })
    expect(await r.readBlob('b1')).toBe('ok')
    expect(await blobId('ok')).toHaveLength(40)
  })
})
