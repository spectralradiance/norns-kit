import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Chats } from './chats.ts'
import { Keys } from './keys.ts'

let folder: string
beforeEach(async () => (folder = await mkdtemp(join(tmpdir(), 'ai-core-'))))
afterEach(() => rm(folder, { recursive: true, force: true }))

const cipher = (mine = 'me', available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s: string) => Buffer.from(`${mine}:${[...s].toReversed().join('')}`),
  decryptString: (b: Buffer) => {
    const [whose, s] = b.toString().split(':')
    if (whose !== mine) throw new Error('not yours')
    return [...s].toReversed().join('')
  },
})

it('keeps keys encrypted, and only for who kept them', async () => {
  const file = join(folder, 'in', 'keys.json')
  const keys = new Keys(file, cipher())
  await keys.set('anthropic', ' secret ')
  await keys.set('openai', 'other')
  expect(await readFile(file, 'utf8')).not.toContain('secret')
  expect(await keys.get('anthropic')).toBe('secret')
  await keys.set('openai', '')
  expect(await keys.names()).toEqual(['anthropic'])
  expect(await new Keys(file, cipher('you')).names()).toEqual([])
  await expect(new Keys(file, cipher('me', false)).set('a', 'b')).rejects.toThrow('can’t encrypt')
})

it('keeps chats, the latest first, and lists them without what was said', async () => {
  const chats = new Chats(join(folder, 'Chats'))
  expect(await chats.list()).toEqual([])
  const chat = (id: string, updated: string) => ({
    id,
    title: id,
    created: updated,
    updated,
    model: 'm',
    messages: [{ role: 'user' as const, text: 'Hi' }],
  })
  await Promise.all([chats.save(chat('a', '1')), chats.save(chat('b', '2'))])
  await chats.save(chat('a', '3'))
  expect((await chats.list()).map((c) => c.id)).toEqual(['a', 'b'])
  expect((await chats.list())[0]).not.toHaveProperty('messages')
  expect((await chats.read('a'))?.messages).toHaveLength(1)
  await chats.remove('a')
  expect(await readdir(chats.folder)).toEqual(['b.json'])
  expect(await chats.read('a')).toBeUndefined()
  await expect(chats.read('../keys')).rejects.toThrow()
})
