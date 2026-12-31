import { connect, connectDrive, remoteFor, type Connection, type RemoteConfig } from './connect.ts'
import type { DriveKind, OAuthClient } from './oauth.ts'
import { AuthError, NotFoundError, type Remote, type RepoInfo } from './remote.ts'
import { EMPTY_BASE, type SyncBase, type SyncOptions, type SyncResult } from './sync.ts'

/** The repository or folder an app syncs with, as its settings show it. */
export type SyncRepo = Pick<RepoInfo, 'name' | 'webUrl' | 'isPrivate'> &
  /** Missing from connections saved before there were cloud drives. */
  Partial<Pick<RepoInfo, 'host'>>

/** What a device keeps between runs. Not secret: the token is stored apart from it. */
export interface SyncSaved {
  config: RemoteConfig
  branch: string
  repo: SyncRepo
  base: SyncBase
  lastSynced?: string
}

/**
 * Where an app keeps the connection, the token and the conflicts still to review. The conflicts are
 * apart from the connection because they outlive it: they hold what a merge left out.
 */
export interface SyncStore<C> {
  load(): Promise<SyncSaved | null>
  save(saved: SyncSaved | null): Promise<void>
  loadToken(): Promise<string | null>
  saveToken(token: string | null): Promise<void>
  loadConflicts(): Promise<C[]>
  saveConflicts(conflicts: C[]): Promise<void>
}

export type SyncStatus =
  | { state: 'off' }
  | { state: 'idle' | 'offline'; lastSynced?: string }
  /** `files` while a download long enough to wait for is under way (see `progressFrom`). */
  | { state: 'syncing'; files?: { done: number; total: number }; lastSynced?: string }
  | { state: 'error'; message: string; needsReconnect: boolean; lastSynced?: string }

export interface SyncSnapshot<C> {
  status: SyncStatus
  repo: SyncRepo | null
  /** What merging had to decide, newest first, for the user to review. */
  conflicts: C[]
}

/** What the controller fills in for each sync; the app adds its files and how they merge. */
export type SyncRun = Pick<SyncOptions<never>, 'remote' | 'branch' | 'base' | 'onProgress'>

/**
 * For an app's files to throw when one changed between being read and being written. Nothing is
 * reported to the user; the sync runs again shortly.
 */
export class LocalChangedError extends Error {}

export interface SyncControllerOptions<C> {
  store: SyncStore<C>
  /** Runs one sync: `sync` with the app's own files, merge and commit message. */
  sync: (run: SyncRun) => Promise<SyncResult<C>>
  /** After each sync that finished, once its files are written here. */
  onSynced?: (result: SyncResult<C>) => void
  /** After each sync that failed; `offline` when the host couldn't be reached at all. */
  onFailed?: (error: unknown, offline: boolean) => void
  /** How long to wait after a change, so a burst of edits makes one commit. */
  changeDelayMs?: number
  /** Conflicts to keep; the oldest go first. */
  maxConflicts?: number
  /** Report how far a download is from this many files up. Left out, it isn't reported. */
  progressFrom?: number
  /** How to reach a host. Tests pass their own. */
  hosts?: {
    connect: typeof connect
    connectDrive: typeof connectDrive
    remoteFor: typeof remoteFor
  }
}

const CHANGE_DELAY_MS = 5000
const RETRY_DELAY_MS = 2000
const STALE_MS = 60_000
const EVERY_MS = 5 * 60_000

/** A fetch that failed to reach the host at all (browsers and Node word it differently). */
const isNetworkError = (e: unknown) =>
  e instanceof TypeError && /fetch|network|load failed/i.test(e.message)

/**
 * Keeps an app's files and a repository in step: holds the connection, runs one sync at a time, and
 * says how it's going. The app decides when: it calls `schedule` after each change, and `syncNow` on
 * launch, on a timer and so on (in a browser, `syncInBrowser` does that).
 */
export class SyncController<C> {
  private readonly options: SyncControllerOptions<C>
  private readonly hosts: NonNullable<SyncControllerOptions<C>['hosts']>
  private saved: SyncSaved | null = null
  private token: string | null = null
  private remote: Remote | null = null
  private status: SyncStatus = { state: 'off' }
  private conflicts: C[] = []
  private snapshot: SyncSnapshot<C>
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | null = null
  private again = false
  private unsent = false
  private loaded: Promise<void> | null = null

  constructor(options: SyncControllerOptions<C>) {
    this.options = options
    this.hosts = options.hosts ?? { connect, connectDrive, remoteFor }
    this.snapshot = this.makeSnapshot()
  }

  /** Reads what was saved. Everything else waits for it; call it first to have the status right. */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      const { store } = this.options
      this.saved = await store.load()
      this.token = await store.loadToken()
      this.conflicts = await store.loadConflicts()
      this.setStatus(
        this.saved && this.token
          ? { state: 'idle', lastSynced: this.saved.lastSynced }
          : { state: 'off' },
      )
    })()
    return this.loaded
  }

  get connected(): boolean {
    return this.saved !== null && this.token !== null
  }

  /** A change made here hasn't been sent: it's waiting for its delay, or the last sync failed. */
  get waiting(): boolean {
    return this.connected && this.unsent
  }

  /** Connected, and the last sync was over a minute ago. */
  get stale(): boolean {
    const last = this.saved?.lastSynced
    return this.connected && (!last || Date.now() - Date.parse(last) > STALE_MS)
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): SyncSnapshot<C> => this.snapshot

  private makeSnapshot(): SyncSnapshot<C> {
    return { status: this.status, repo: this.saved?.repo ?? null, conflicts: this.conflicts }
  }

  private emit() {
    this.snapshot = this.makeSnapshot()
    for (const listener of this.listeners) listener()
  }

  private setStatus(status: SyncStatus) {
    this.status = status
    this.emit()
  }

  private getRemote(): Remote | null {
    if (!this.saved || !this.token) return null
    this.remote ??= this.hosts.remoteFor(this.saved.config, this.token)
    return this.remote
  }

  /** Where the files are synced, for what an app sends beside them. */
  target(): { remote: Remote; branch: string } | null {
    const remote = this.getRemote()
    return remote && this.saved ? { remote, branch: this.saved.branch } : null
  }

  /** Checks the address and token, saves them, and runs the first sync. */
  async connect(url: string, token: string): Promise<void> {
    await this.load()
    await this.use(await this.hosts.connect(url, token.trim()), token.trim())
  }

  /** The same for a folder in a cloud drive, with the token its sign-in ended with. */
  async connectDrive(
    kind: DriveKind,
    client: OAuthClient,
    token: string,
    folder: string,
  ): Promise<void> {
    await this.load()
    await this.use(await this.hosts.connectDrive(kind, client, token, folder), token)
  }

  private async use({ config, info }: Connection, token: string): Promise<void> {
    const saved: SyncSaved = {
      config,
      branch: info.defaultBranch,
      repo: {
        host: info.host,
        name: info.name,
        webUrl: info.webUrl,
        isPrivate: info.isPrivate,
      },
      // A new connection starts from nothing: the first sync merges this device's files with
      // whatever is already there.
      base: EMPTY_BASE,
    }
    // Saved first: a device that can't keep the token isn't connected.
    await this.options.store.saveToken(token)
    await this.options.store.save(saved)
    this.saved = saved
    this.token = token
    this.remote = null
    this.setStatus({ state: 'idle' })
    await this.syncNow()
  }

  /** Stops syncing and forgets the token. The files stay, and so do the conflicts to review. */
  async disconnect(): Promise<void> {
    await this.load()
    clearTimeout(this.timer)
    this.saved = null
    this.token = null
    this.remote = null
    this.unsent = false
    this.setStatus({ state: 'off' })
    await this.options.store.save(null)
    await this.options.store.saveToken(null)
  }

  private async setConflicts(conflicts: C[]) {
    this.conflicts = conflicts
    this.emit()
    await this.options.store.saveConflicts(conflicts)
  }

  /** Takes the conflicts that match off the list. */
  async dismissConflicts(matches: (conflict: C) => boolean): Promise<void> {
    await this.load()
    await this.setConflicts(this.conflicts.filter((conflict) => !matches(conflict)))
  }

  /** Syncs shortly after the last change. */
  schedule(delayMs = this.options.changeDelayMs ?? CHANGE_DELAY_MS): void {
    if (!this.connected) return
    this.unsent = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.syncNow(), delayMs)
  }

  /** Syncs now, or right after the sync already running. */
  syncNow(): Promise<void> {
    clearTimeout(this.timer)
    this.unsent = false
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.run().finally(() => {
      this.running = null
      if (this.again) {
        this.again = false
        void this.syncNow()
      }
    })
    return this.running
  }

  private async run() {
    await this.load()
    const remote = this.getRemote()
    const { saved } = this
    if (!remote || !saved) return
    // Once disconnected, this sync has nothing more to say, and mustn't bring the settings back.
    const current = () => this.saved === saved
    const { store, progressFrom = Infinity, maxConflicts = 100 } = this.options
    if ((globalThis.navigator as { onLine?: boolean } | undefined)?.onLine === false) {
      this.unsent = true
      this.setStatus({ state: 'offline', lastSynced: saved.lastSynced })
      return
    }
    this.setStatus({ state: 'syncing', lastSynced: saved.lastSynced })
    try {
      const result = await this.options.sync({
        remote,
        branch: saved.branch,
        base: saved.base,
        onProgress: (done, total) => {
          if (total < progressFrom || !current()) return
          this.setStatus({
            state: 'syncing',
            files: { done, total },
            lastSynced: saved.lastSynced,
          })
        },
      })
      // The files are merged by now, connected or not, so what the merge left out is kept.
      const found = result.merged.flatMap((entry) => entry.conflicts)
      if (found.length)
        await this.setConflicts([...found, ...this.conflicts].slice(0, maxConflicts))
      if (current()) {
        saved.base = result.base
        saved.lastSynced = new Date().toISOString()
        await store.save(saved)
      }
      this.options.onSynced?.(result)
      if (current()) this.setStatus({ state: 'idle', lastSynced: saved.lastSynced })
    } catch (e) {
      if (!current()) return
      this.unsent = true
      if (e instanceof LocalChangedError) {
        this.setStatus({ state: 'idle', lastSynced: saved.lastSynced })
        this.schedule(RETRY_DELAY_MS)
        return
      }
      const offline = isNetworkError(e)
      if (!offline) console.error('Sync failed', e)
      this.options.onFailed?.(e, offline)
      this.setStatus(
        offline
          ? { state: 'offline', lastSynced: saved.lastSynced }
          : {
              state: 'error',
              message: e instanceof Error ? e.message : String(e),
              needsReconnect: e instanceof AuthError || e instanceof NotFoundError,
              lastSynced: saved.lastSynced,
            },
      )
    }
  }
}

/**
 * Syncs now, and from then on whenever a page should: when the network returns, when the page comes
 * back after a while, when it's left with a change waiting, and every five minutes while it's shown,
 * so another device's edits turn up. Resolves after the first sync.
 */
export function syncInBrowser<C>(controller: SyncController<C>): Promise<void> {
  const ifStale = () => {
    if (controller.stale) void controller.syncNow()
  }
  window.addEventListener('online', () => void controller.syncNow())
  window.addEventListener('focus', ifStale)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ifStale()
    // The delay may never end once the page is left.
    else if (controller.waiting) void controller.syncNow()
  })
  setInterval(() => {
    if (document.visibilityState === 'visible') void controller.syncNow()
  }, EVERY_MS)
  return controller.syncNow()
}
