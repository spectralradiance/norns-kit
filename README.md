# norns-kit

Shared packages for the three Norn apps: **Urdr Reader** (reading), **Verdandi Writer**
(writing) and **Skuldr Social** (publishing and people). The apps live in their own repos and
depend on these packages from npm, under the `@norn-apps` scope.

See [PLAN.md](PLAN.md) for the cross-app plan: which app owns what, the shared stack and
look, and the roadmap.

## Packages

| Package | Contents | Status |
| --- | --- | --- |
| [`@norn-apps/config`](packages/config) | TypeScript, oxlint, Prettier and Vitest presets | [On npm](https://www.npmjs.com/package/@norn-apps/config) |
| `@norn-apps/ui` | Tokens, themes, fonts, components | Planned |
| [`@norn-apps/atproto-lexicons`](packages/atproto-lexicons) | Draft AT Protocol record types (`app.skuldr.*`) | [On npm](https://www.npmjs.com/package/@norn-apps/atproto-lexicons) |
| [`@norn-apps/speech`](packages/speech) | Read-aloud: sentence splitting and a Web Speech speaker | [On npm](https://www.npmjs.com/package/@norn-apps/speech) |
| [`@norn-apps/speech-kokoro`](packages/speech-kokoro) | Kokoro neural voices on the device (WebGPU or CPU) for `@norn-apps/speech` | [On npm](https://www.npmjs.com/package/@norn-apps/speech-kokoro) |
| [`@norn-apps/speech-listen`](packages/speech-listen) | Listening on the device: notices someone talking and writes down what they said | Not published yet |
| [`@norn-apps/ai-core`](packages/ai-core) | AI for the apps: models, tools, one history, and a server that lets Claude use them | Not published yet |
| [`@norn-apps/markdown-editor`](packages/markdown-editor) | Markdown edited as it reads, as a React component and as CodeMirror extensions | Not published yet |
| [`@norn-apps/talking-face`](packages/talking-face) | A face drawn in characters, whose mouth follows a voice as it's heard | Not published yet |
| `@norn-apps/formats` | Highlight export, deep links, share URL | Planned |
| `@norn-apps/fetch` | SSRF-safe fetch, Readability extraction | Planned |
| `@norn-apps/atproto` | OAuth client, identity, instance picker | Planned |

The desktop apps are installed and updated in Windows by the [installer](installer).

## Working on it

Requires Node 22.18+.

```bash
npm install
npm run check     # Prettier, oxlint, the fixture app that uses every preset, and the tests
npm run format    # rewrite files in the shared style
```

`fixtures/consumer` is a tiny private app that uses `@norn-apps/config` the way the Norn apps
do, so `npm run check` proves the presets resolve and pass. It isn't published.

To try a change in an app before publishing, install the local copy there
(`npm install ../norns-kit/packages/config`), then switch back to the published version
before committing.

## Releasing

Versions and changelogs are managed with [Changesets](https://github.com/changesets/changesets):

```bash
npm run changeset          # describe a change and pick patch, minor or major
npm run version-packages   # apply pending changesets: bump versions, write changelogs
npm run release            # run the checks, then publish new versions to npm
```

Publishing needs you signed in to npm (`npm login`) as a member of the `norn-apps`
organization.

## License

GPL-3.0-or-later ([LICENSE](LICENSE)), with an additional permission for app store
distribution ([LICENSE-EXCEPTION](LICENSE-EXCEPTION)). Contributions are accepted under the
same terms.
