import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { modelFiles, speechModels } from './modelFiles.ts'

let folder: string
let server: Server
let body: string
let asked: number
let speech: ReturnType<typeof modelFiles>

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'speech-models-'))
  body = 'a made-up model'
  asked = 0
  server = createServer((_, res) => {
    asked += 1
    res.end(body)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  speech = modelFiles(
    [
      {
        name: 'who/what/onnx/model.onnx',
        at: 'who/what/v1/onnx/model.onnx',
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
        size: body.length,
        hash: createHash('sha256').update(body).digest('hex'),
      },
    ],
    folder,
  )
})
afterEach(async () => {
  server.close()
  await rm(folder, { recursive: true, force: true })
})
const NAME = 'who/what/onnx/model.onnx'

it('downloads once, and serves only what it has', async () => {
  expect(await speech.state()).toMatchObject({ state: 'none' })
  expect((await speech.respond(NAME)).status).toBe(404)
  await speech.get()
  await speech.get()
  expect([asked, (await speech.state()).state]).toEqual([1, 'ready'])
  expect(await (await speech.respond(NAME)).text()).toBe(body)
  expect((await speech.respond('who/what/config.json')).status).toBe(404)
  expect((await speech.respond('../vault.json')).status).toBe(404)
  // Another app's, at another version.
  await writeFile(join(folder, 'who', 'what', 'v2'), 'theirs')
  await speech.remove()
  expect(await readdir(join(folder, 'who', 'what'))).toEqual(['v1', 'v2'])
  expect((await speech.state()).state).toBe('none')
})

it('keeps nothing that isn’t what was asked for', async () => {
  body = 'another thing!!'
  await speech.get()
  expect(await speech.state()).toMatchObject({
    state: 'none',
    problem: expect.stringContaining('thrown away') as string,
  })
  expect(await readdir(join(folder, 'who', 'what', 'v1', 'onnx'))).toEqual([])
})

it('downloads as it hands over, once, and not what is wrong', async () => {
  const response = await speech.respond(NAME, { fetching: true })
  expect(response.headers.get('content-length')).toBe(String(body.length))
  expect(await response.text()).toBe(body)
  expect(await (await speech.respond(NAME, { fetching: true })).text()).toBe(body)
  expect([asked, (await speech.state()).state]).toEqual([1, 'ready'])
  await speech.remove()
  body = 'another thing!!'
  await expect(speech.respond(NAME, { fetching: true }).then((r) => r.text())).rejects.toThrow()
  expect(await readdir(join(folder, 'who', 'what', 'v1', 'onnx'))).toEqual([])
})

it('knows small files by the fingerprint Git gives them', async () => {
  const [file] = speechModels()
  const git = createHash('sha1').update(`blob ${body.length}\0${body}`).digest('hex')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const small = modelFiles([{ ...file, url, size: body.length, hash: git }], folder)
  await small.get()
  expect(await small.state()).toMatchObject({ state: 'ready' })
})

it('picks the files for a device and some voices', () => {
  const names = speechModels({ device: 'webgpu', voices: ['af_heart'] }).map((f) => f.name)
  expect(names).toHaveLength(13)
  expect(names.join()).not.toMatch(/whisper-base|quantized/)
  const listening = speechModels({ device: 'webgpu', speaking: false }).map((f) => f.name)
  expect(listening.join()).toMatch(/silero.*whisper-small/)
  expect(listening.join()).not.toMatch(/Kokoro/)
  const small = speechModels({ device: 'wasm', voices: [] }).map((f) => f.name)
  expect(small.join()).toMatch(/whisper-base.*model_quantized/)
  expect(small.join()).not.toMatch(/whisper-small|Kokoro\S*\/onnx\/model\.onnx|voices/)
})
