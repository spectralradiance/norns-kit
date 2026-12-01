import { describe, expect, it } from 'vitest'
import { blobId, encodePath, fromBase64, toBase64 } from './encoding.ts'

describe('blobId', () => {
  it('matches git hash-object', async () => {
    // printf '' | git hash-object --stdin ; echo hello | git hash-object --stdin
    expect(await blobId('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
    expect(await blobId('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })

  it('counts bytes, not characters', async () => {
    // printf 'é' | git hash-object --stdin  ("é" is two bytes in UTF-8)
    expect(await blobId('é')).toBe('4b04fff51468d8ab5201ab02b725dc477bc7cb45')
  })
})

describe('base64', () => {
  it('round-trips UTF-8, including text wrapped by the host', () => {
    const text = 'Stanisław Lem — «Solaris» 🌊\n'.repeat(100)
    const b64 = toBase64(text)
    expect(fromBase64(b64)).toBe(text)
    expect(fromBase64(b64.replace(/(.{60})/g, '$1\n'))).toBe(text)
  })

  it('encodes path segments but keeps slashes', () => {
    expect(encodePath('items/a b#1.json')).toBe('items/a%20b%231.json')
  })
})
