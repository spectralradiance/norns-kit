# @norn-apps/git-sync

Keep a folder of text files in step with a Git repository the user owns, from a web app. A folder in
Dropbox or Google Drive can stand in for the repository (see Cloud drives).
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
between, it pulls and tries again. From GitHub they come a hundred to a request, and `onProgress`
says how far a long download is. If the branch disappears it stops rather than deleting the
local files.

For plain text such as Markdown notes, `textMerge` (or `mergeText(base, ours, theirs)`) merges
line by line, as Git does. Lines changed on one side only come from that side. Where both sides
changed the same or neighbouring lines, this device's lines are kept, and each such place is
reported as a `TextConflict` with the other side's lines, so the app can keep them where the
user will find them. A file deleted on one side and edited on the other is kept with the edits.

Only text files sync: keep images and other binary files out with `include`. On GitHub,
`remote.binary` lists, stores and reads files of any kind beside them, for the app to pass on as it
likes. `maxBytes` is the longest it takes, so cut a longer file into parts.

## Keep in step

`SyncController` does the rest of what an app needs: it keeps the connection, waits for a pause after
each change, runs one sync at a time, and says how it's going. The app gives it a `store` for the
connection, the token and the conflicts, and a function that runs one `sync`:

```ts
import { sync, SyncController, syncInBrowser } from '@norn-apps/git-sync'

const controller = new SyncController({
  store, // load, save, loadToken, saveToken, loadConflicts, saveConflicts
  sync: (run) => sync({ ...run, include, local, merge, message: 'Update from my app' }),
})
await controller.load()
await controller.connect(url, token) // or connectDrive(...)
controller.schedule() // after each change
void syncInBrowser(controller) // in a page: on launch, on return, on leaving, every five minutes
```

`subscribe` and `getSnapshot` fit React's `useSyncExternalStore`. If a file changes between being
read and written, have `local.apply` throw `LocalChangedError`, and the sync runs again shortly.
Disconnecting forgets the token but keeps the conflicts, which hold what a merge left out.

## Cloud drives

| Drive | Adapter | Notes |
| --- | --- | --- |
| Dropbox | `dropbox()` | Works anywhere. Each write names the version it replaces, so a lost race is caught |
| Google Drive | `googleDrive()` | Desktop apps. Scope `drive.file`, so only files the app made. Each file is checked just before it's written |

```ts
import { connectDrive, startSignIn } from '@norn-apps/git-sync'

const signIn = await startSignIn('dropbox', { id: APP_KEY })
// Open signIn.url; Dropbox shows the user a code to paste back.
const token = await signIn.finish(code) // store it, as you would a Git token
const { config, remote, info } = await connectDrive('dropbox', { id: APP_KEY }, token, 'MyApp')
```

For Google Drive in a desktop app, `signInThroughBrowser` from `@norn-apps/git-sync/loopback`
(Node) opens the page and returns the `code` and `redirectUri` for `finish`.

The files are ordinary files. The drive's own checksums stand in for blob IDs, and a hash of the
listing for a commit, so `sync` works as it does with Git, with three differences. A push isn't
all or nothing: if it's cut short, the next sync finishes it. Earlier versions last about 30 days;
an edit older than that merges as if both files were new, so differences are reported rather than
lost. And an emptied folder stops sync instead of deleting the local files.

`MemoryRemote` is an in-memory repository for tests.
