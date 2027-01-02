import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Message } from './models/types.ts'

export interface Chat {
  id: string
  title: string
  created: string
  updated: string
  /** The `ModelChoice` it was last with. */
  model: string
  messages: Message[]
}
export type ChatLine = Omit<Chat, 'messages'>

const NAME = /^[\w-]+\.json$/
const MOST = 100

/** An app's chats, in a folder: a file each. */
export class Chats {
  readonly folder: string
  private writing: Promise<unknown> = Promise.resolve()
  constructor(folder: string) {
    this.folder = folder
  }

  path(id: string) {
    if (!NAME.test(`${id}.json`)) throw new Error('That isn’t a chat.')
    return join(this.folder, `${id}.json`)
  }

  async read(id: string): Promise<Chat | undefined> {
    try {
      return JSON.parse(await readFile(this.path(id), 'utf8')) as Chat
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw e
    }
  }

  /** One at a time, each in full beside the old one first, so there's never half a chat. */
  save(chat: Chat): Promise<void> {
    const path = this.path(chat.id)
    const text = JSON.stringify(chat, null, 1)
    const write = async () => {
      await mkdir(this.folder, { recursive: true })
      await writeFile(`${path}.tmp`, text)
      await rename(`${path}.tmp`, path)
    }
    const done = this.writing.then(write, write)
    this.writing = done.catch(() => {})
    return done
  }

  async remove(id: string, remove: (path: string) => Promise<void> = (path) => rm(path)) {
    const path = this.path(id)
    await this.writing
    await remove(path)
  }

  /** The latest, newest first. */
  async list(): Promise<ChatLine[]> {
    let names: string[]
    try {
      names = (await readdir(this.folder)).filter((n) => NAME.test(n))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
    const dated = await Promise.all(
      names.map(async (name) => ({
        id: name.slice(0, -5),
        at: (await stat(join(this.folder, name)).catch(() => undefined))?.mtimeMs ?? 0,
      })),
    )
    const latest = dated.toSorted((a, b) => b.at - a.at).slice(0, MOST)
    const read = await Promise.all(latest.map(({ id }) => this.read(id).catch(() => undefined)))
    return read
      .flatMap((chat) => {
        if (!chat) return []
        const { messages: _, ...line } = chat
        return [line]
      })
      .toSorted((a, b) => b.updated.localeCompare(a.updated))
  }
}
