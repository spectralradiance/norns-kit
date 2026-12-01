import { describe, expect, it } from 'vitest'

import { opfsModelCache } from './fileCache.ts'

type Node = Map<string, Node> | { data: Uint8Array }

const notFound = () => new DOMException('Not found', 'NotFoundError')

/** An in-memory OPFS directory: enough of the File System API for the cache. */
function fakeDirectory(node: Map<string, Node> = new Map()): FileSystemDirectoryHandle {
  return {
    async getDirectoryHandle(name: string, { create = false } = {}) {
      if (!node.has(name)) {
        if (!create) throw notFound()
        node.set(name, new Map())
      }
      return fakeDirectory(node.get(name) as Map<string, Node>)
    },
    async getFileHandle(name: string, { create = false } = {}) {
      if (!node.has(name)) {
        if (!create) throw notFound()
        node.set(name, { data: new Uint8Array() })
      }
      const entry = node.get(name) as { data: Uint8Array }
      return {
        getFile: async () => new File([entry.data as Uint8Array<ArrayBuffer>], name),
        async createWritable() {
          const chunks: Uint8Array[] = []
          // Like the real thing, the file changes only on close.
          return new WritableStream<Uint8Array>({
            write: (chunk) => void chunks.push(chunk),
            close: async () => {
              entry.data = new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer())
            },
          })
        },
      }
    },
    async removeEntry(name: string) {
      if (!node.delete(name)) throw notFound()
    },
  } as unknown as FileSystemDirectoryHandle
}

const MODEL_URL =
  'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model.onnx'

describe('opfsModelCache', () => {
  it('stores, finds and deletes a file by its URL', async () => {
    const cache = (await opfsModelCache(fakeDirectory()))!
    expect(await cache.match(MODEL_URL)).toBeUndefined()

    await cache.put(MODEL_URL, new Response(new Uint8Array([1, 2, 3])))
    const found = await cache.match(MODEL_URL)
    expect(found?.headers.get('content-length')).toBe('3')
    expect([...new Uint8Array(await found!.arrayBuffer())]).toEqual([1, 2, 3])

    expect(await cache.delete(MODEL_URL)).toBe(true)
    expect(await cache.match(MODEL_URL)).toBeUndefined()
    expect(await cache.delete(MODEL_URL)).toBe(false)
  })

  it('keeps nothing of a write that fails partway', async () => {
    const cache = (await opfsModelCache(fakeDirectory()))!
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        controller.error(new Error('Network lost'))
      },
    })
    await expect(cache.put(MODEL_URL, new Response(body))).rejects.toThrow('Network lost')
    expect(await cache.match(MODEL_URL)).toBeUndefined()
  })

  it('is null where there is no OPFS', async () => {
    expect(await opfsModelCache()).toBeNull()
  })
})
