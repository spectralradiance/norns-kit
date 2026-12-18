import { describe, expect, it } from 'vitest'
import { connect, detectHost, parseRepoUrl, tokenHelp } from './connect.ts'
import { fakeFetch, json } from './fakeFetch.ts'
import { SyncError } from './remote.ts'

describe('parseRepoUrl', () => {
  it.each([
    ['https://github.com/me/library', 'https://github.com', 'me/library'],
    ['https://github.com/me/library.git', 'https://github.com', 'me/library'],
    ['github.com/me/library/', 'https://github.com', 'me/library'],
    ['git@github.com:me/library.git', 'https://github.com', 'me/library'],
    ['https://github.com/me/library/tree/main', 'https://github.com', 'me/library/tree/main'],
    ['https://gitlab.com/group/sub/library', 'https://gitlab.com', 'group/sub/library'],
    ['https://gitlab.com/group/sub/library/-/tree/main', 'https://gitlab.com', 'group/sub/library'],
    ['ssh://git@codeberg.org:22/me/library.git', 'https://codeberg.org', 'me/library'],
  ])('%s', (input, origin, path) => {
    expect(parseRepoUrl(input)).toEqual({ origin, path })
  })

  it('rejects addresses without an owner and a repository, and plain http', () => {
    expect(() => parseRepoUrl('https://github.com/me')).toThrow(SyncError)
    expect(() => parseRepoUrl('http://example.com/me/library')).toThrow(/https/)
    expect(() => parseRepoUrl('not a url at all')).toThrow(SyncError)
  })
})

describe('detectHost', () => {
  it('knows the big public hosts without asking', async () => {
    const f = fakeFetch({})
    expect(await detectHost('https://codeberg.org', 't', f.fetch)).toBe('forgejo')
    expect(f.calls).toEqual([])
  })

  it('asks a self-hosted one which API it speaks', async () => {
    const forgejoHost = fakeFetch({
      'GET https://git.example.org/api/v1/version': () => json({ version: '9.0.0' }),
    })
    expect(await detectHost('https://git.example.org', 't', forgejoHost.fetch)).toBe('forgejo')

    const gitlabHost = fakeFetch({
      'GET https://code.example.org/api/v1/version': () => json({}, 404),
      'GET https://code.example.org/api/v4/version': () => json({ version: '18.0' }),
    })
    expect(await detectHost('https://code.example.org', 't', gitlabHost.fetch)).toBe('gitlab')
  })

  it('explains when it can’t tell', async () => {
    const f = fakeFetch({
      'GET https://x.example/api': () => json({}, 404),
    })
    await expect(detectHost('https://x.example', 't', f.fetch)).rejects.toThrow(/CORS/)
  })
})

const githubRepo = (push: boolean) =>
  fakeFetch({
    'GET https://api.github.com/repos/me/library': () =>
      json({
        full_name: 'me/library',
        html_url: 'https://github.com/me/library',
        default_branch: 'main',
        private: true,
        permissions: { push },
      }),
  })

describe('connect', () => {
  it('trims page paths after owner/repo once the host is known', async () => {
    const c = await connect(
      'https://github.com/me/library/tree/main',
      ' tok ',
      githubRepo(true).fetch,
    )
    expect(c.config).toEqual({ host: 'github', origin: 'https://github.com', path: 'me/library' })
    expect(c.info.name).toBe('me/library')
  })

  it('needs a token that can push', async () => {
    await expect(connect('github.com/me/library', '', githubRepo(true).fetch)).rejects.toThrow(
      /token/,
    )
    await expect(connect('github.com/me/library', 'tok', githubRepo(false).fetch)).rejects.toThrow(
      /not write/,
    )
  })
})

describe('tokenHelp', () => {
  it('points at each host’s token page', () => {
    expect(tokenHelp({ host: 'forgejo', origin: 'https://codeberg.org' }).url).toBe(
      'https://codeberg.org/user/settings/applications',
    )
  })
})
