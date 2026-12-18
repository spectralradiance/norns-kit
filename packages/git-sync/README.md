# @norn-apps/git-sync

Keep a folder of text files in step with a Git repository the user owns, from a web app.
Browsers can't use the Git protocol with GitHub or GitLab (it sends no CORS headers), so this
talks to each host's REST API instead. The repository stays ordinary Git: the user can clone
it, edit it by hand, or move it to another host.

| Host | Adapter | Notes |
| --- | --- | --- |
| GitHub (and Enterprise Server) | `github()` | Commits through the Git Data API; the branch only fast-forwards, so a lost race is caught |
| GitLab (gitlab.com or self-managed) | `gitlab()` | Token needs the `api` scope. The branch is checked just before committing |
| Forgejo, Gitea, Codeberg | `forgejo()` | Each changed file carries its previous blob ID. Self-hosted instances must allow CORS |

A real-Git adapter (isomorphic-git) for installed apps can implement the same `Remote`.

```bash
npm install @norn-apps/git-sync
```

## Connect

```ts
import { connect } from '@norn-apps/git-sync'

const { config, remote, info } = await connect('https://codeberg.org/me/library', token)
// config: { host: 'forgejo', origin: 'https://codeberg.org', path: 'me/library' }; store it.
// Later: remoteFor(config, token)
```

`connect` accepts the page address, the HTTPS clone URL or the SSH one, works out the host
(well-known hosts by name, others by asking `/api/v1/version` and `/api/v4/version`), and
checks the token can push. `tokenHelp(config)` says where to make a token and what to give it.

## Sync

```ts
import { EMPTY_BASE, sync } from '@norn-apps/git-sync'

const result = await sync({
  remote,
  branch: info.defaultBranch,
  base: savedBase ?? EMPTY_BASE,
  include: (path) => path.startsWith('notes/'),
  local: { read: readAllFiles, apply: writeFiles },
  merge: ({ base, ours, theirs }) => ({ content: myMerge(base, ours, theirs), conflicts: [] }),
  message: 'Update from my app',
})
savedBase = result.base
```

One call pulls what changed, merges files changed on both sides with your `merge` (you know
your file format; the package doesn't), and pushes this device's changes as one commit. Files
are compared by Git blob ID, so only changed files are downloaded. If someone pushes in
between, it pulls and tries again. If the branch disappears it stops rather than deleting the
local files.

For plain text such as Markdown notes, `textMerge` (or `mergeText(base, ours, theirs)`) merges
line by line, as Git does. Lines changed on one side only come from that side. Where both sides
changed the same or neighbouring lines, this device's lines are kept, and each such place is
reported as a `TextConflict` with the other side's lines, so the app can keep them where the
user will find them. A file deleted on one side and edited on the other is kept with the edits.

Only text files sync: keep images and other binary files out with `include`.

`MemoryRemote` is an in-memory repository for tests.
