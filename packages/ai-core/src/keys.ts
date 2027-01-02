import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** The system's own encryption, as Electron's `safeStorage` has it. */
export interface Cipher {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

/**
 * The user's keys for models, each encrypted so that only they, on this computer, can read it. An
 * app's page is only ever told which there are.
 */
export class Keys {
  private readonly file: string
  private readonly cipher: Cipher
  constructor(file: string, cipher: Cipher) {
    this.file = file
    this.cipher = cipher
  }

  private async all(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(this.file, 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }

  async get(name: string): Promise<string | undefined> {
    const kept = (await this.all())[name]
    if (!kept) return undefined
    try {
      return this.cipher.decryptString(Buffer.from(kept, 'base64'))
    } catch {
      // Kept by another user, or on another computer.
      return undefined
    }
  }

  /** Those there are, and can be read. */
  async names(): Promise<string[]> {
    const names = Object.keys(await this.all())
    const found = await Promise.all(names.map(async (n) => ((await this.get(n)) ? [n] : [])))
    return found.flat()
  }

  /** Nothing in place of a key forgets it. */
  async set(name: string, key: string) {
    const { [name]: _, ...all } = await this.all()
    if (key.trim()) {
      if (!this.cipher.isEncryptionAvailable())
        throw new Error('This computer can’t encrypt keys, so it wasn’t kept.')
      all[name] = this.cipher.encryptString(key.trim()).toString('base64')
    }
    await mkdir(dirname(this.file), { recursive: true })
    await writeFile(`${this.file}.tmp`, JSON.stringify(all, null, 2))
    await rename(`${this.file}.tmp`, this.file)
  }
}
