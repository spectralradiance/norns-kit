import { describe, expect, it } from 'vitest'

import { MemoryRemote } from './memory.ts'
import { mergeText, textMerge } from './mergeText.ts'
import { EMPTY_BASE, sync, type LocalFiles } from './sync.ts'

const base = '# One\n\nfirst\n\n# Two\n\nsecond\n\n# Three\n\nthird\n'

describe('mergeText', () => {
  it('takes changes to different lines from both sides', () => {
    const ours = base.replace('first', 'first, edited here')
    const theirs = base.replace('third', 'third, edited there')
    expect(mergeText(base, ours, theirs)).toEqual({
      content: base.replace('first', 'first, edited here').replace('third', 'third, edited there'),
    })
  })

  it('keeps our lines where both sides changed the same lines, and reports theirs', () => {
    const ours = base.replace('second', 'second (mine)')
    const theirs = base.replace('second', 'second (theirs)')
    const out = mergeText(base, ours, theirs)
    expect(out.content).toBe(ours)
    expect(out.conflicts).toEqual([
      { kind: 'edit', line: 7, ours: 'second (mine)\n', theirs: 'second (theirs)\n' },
    ])
  })

  it('agrees when both sides made the same change', () => {
    const both = base.replace('second', 'same')
    expect(mergeText(base, both, both)).toEqual({ content: both })
    // Overlapping but identical edits inside a larger change aren't conflicts either.
    const ours = base.replace('second', 'same').replace('third', 'mine')
    expect(mergeText(base, ours, both)).toEqual({ content: ours })
  })

  it('keeps line endings, CRLF included, and a missing final newline', () => {
    const crlf = 'a\r\nb\r\nc\r\nd\r\ne'
    expect(mergeText(crlf, 'a\r\nB\r\nc\r\nd\r\ne', 'a\r\nb\r\nc\r\nd\r\nE')).toEqual({
      content: 'a\r\nB\r\nc\r\nd\r\nE',
    })
  })

  it('treats edits to neighbouring lines as a conflict, as Git does', () => {
    const out = mergeText('a\nb\nc\n', 'a\nB\nc\n', 'a\nb\nC\n')
    expect(out.content).toBe('a\nB\nc\n')
    expect(out.conflicts).toHaveLength(1)
  })

  it('keeps an edited file that the other side deleted, and reports it', () => {
    const edited = base.replace('first', 'changed')
    expect(mergeText(base, edited, null)).toEqual({
      content: edited,
      conflicts: [{ kind: 'delete', line: 1, ours: edited, theirs: '' }],
    })
    expect(mergeText(base, null, edited).content).toBe(edited)
  })

  it('lets a deletion stand when the other side left the file alone', () => {
    expect(mergeText(base, null, base)).toEqual({ content: null })
  })

  it('merges files added on both sides against an empty base', () => {
    expect(mergeText(null, 'same\n', 'same\n')).toEqual({ content: 'same\n' })
    const out = mergeText(null, 'mine\n', 'theirs\n')
    expect(out.content).toBe('mine\n')
    expect(out.conflicts?.[0]).toMatchObject({ kind: 'edit', ours: 'mine\n', theirs: 'theirs\n' })
  })
})

describe('textMerge with sync', () => {
  class Device implements LocalFiles {
    files = new Map<string, string>()
    base = EMPTY_BASE
    async read() {
      return new Map(this.files)
    }
    async apply(changes: { path: string; content: string | null }[]) {
      for (const c of changes)
        if (c.content === null) this.files.delete(c.path)
        else this.files.set(c.path, c.content)
    }
  }

  it('merges two devices editing different sections of one file', async () => {
    const remote = new MemoryRemote()
    const run = async (device: Device) => {
      const result = await sync({
        remote,
        branch: 'main',
        local: device,
        base: device.base,
        include: () => true,
        merge: textMerge,
        message: 'Sync',
      })
      device.base = result.base
      return result
    }
    const desk = new Device()
    const phone = new Device()
    desk.files.set('Doc/Doc.md', base)
    await run(desk)
    await run(phone)
    expect(phone.files.get('Doc/Doc.md')).toBe(base)

    desk.files.set('Doc/Doc.md', base.replace('first', 'desk'))
    phone.files.set('Doc/Doc.md', base.replace('third', 'phone'))
    await run(desk)
    const result = await run(phone)
    expect(result.merged).toEqual([{ path: 'Doc/Doc.md', conflicts: [] }])
    await run(desk)
    const merged = base.replace('first', 'desk').replace('third', 'phone')
    expect(desk.files.get('Doc/Doc.md')).toBe(merged)
    expect(phone.files.get('Doc/Doc.md')).toBe(merged)
  })
})
