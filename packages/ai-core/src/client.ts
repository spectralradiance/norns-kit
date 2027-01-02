import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { SUMMARY, VERSIONS } from './mcp.ts'
import type { Schema, Tool } from './tools.ts'

export interface UseOptions {
  /** The app whose tools they are, as the history names it. */
  app: string
  /** Who's asking, for the other side to know. */
  by: string
  command: string
  args: readonly string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** How long an answer may take. */
  waitMs?: number
}

export interface ToolSource {
  app: string
  /** What an assistant should know before using them. */
  instructions: string
  tools: Tool[]
  /** Ends the program. */
  close: () => void
}

interface Answer {
  id?: number
  result?: unknown
  error?: { message?: string }
}

/**
 * The other end of `serveTools`: starts a program that offers tools over the Model Context Protocol
 * and gives them as an app's own, so that a model in one app can use those of another.
 */
export async function useTools(options: UseOptions): Promise<ToolSource> {
  const { app, by, command, args, cwd, env, waitMs = 30_000 } = options
  const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: 'pipe' })
  const waiting = new Map<number, { done: (result: unknown) => void; fail: (e: Error) => void }>()
  let last = 0
  let trouble = ''
  let gone: Error | undefined
  const end = (why: string) => {
    gone ??= new Error(why)
    for (const { fail } of waiting.values()) fail(gone)
    waiting.clear()
  }
  child.stderr.on('data', (text) => (trouble = (trouble + String(text)).slice(-2000)))
  child.on('error', (e) => end(e.message))
  // Once all it said has been read.
  child.on('close', () => end(trouble.trim() || 'It stopped.'))
  // Writing to a program that has just ended isn't worth more than its ending.
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
    let answer: Answer
    try {
      answer = JSON.parse(line) as Answer
    } catch {
      return
    }
    const asked = waiting.get(answer.id ?? -1)
    if (!asked) return
    waiting.delete(answer.id!)
    if (answer.error) asked.fail(new Error(answer.error.message ?? 'Something went wrong.'))
    else asked.done(answer.result)
  })

  const ask = <T>(method: string, params: object = {}) =>
    new Promise<T>((done, fail) => {
      if (gone) return fail(gone)
      const id = ++last
      const late = setTimeout(() => {
        waiting.delete(id)
        fail(new Error('It took too long to answer.'))
      }, waitMs)
      waiting.set(id, {
        done: (result) => (clearTimeout(late), done(result as T)),
        fail: (e) => (clearTimeout(late), fail(e)),
      })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const close = () => {
    // It ends when there's nothing more to come.
    child.stdin.end()
    setTimeout(() => child.kill(), 3000).unref()
  }

  try {
    const { instructions = '' } = await ask<{ instructions?: string }>('initialize', {
      protocolVersion: VERSIONS[0],
      capabilities: {},
      clientInfo: { name: by, version: '1' },
    })
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
    )
    const { tools } = await ask<{
      tools: {
        name: string
        description?: string
        inputSchema: Schema
        annotations?: { readOnlyHint?: boolean }
      }[]
    }>('tools/list')
    return {
      app,
      instructions,
      close,
      tools: tools.map(({ name, description = '', inputSchema, annotations }) => ({
        app,
        name,
        description,
        input: {
          type: 'object',
          properties: inputSchema.properties ?? {},
          required: inputSchema.required ?? [],
        },
        // One that doesn't say may change something.
        changes: annotations?.readOnlyHint !== true,
        run: async (input) => {
          const { content, isError, _meta } = await ask<{
            content: { type: string; text?: string }[]
            isError?: boolean
            _meta?: Record<string, unknown>
          }>('tools/call', { name, arguments: input })
          const text = content.map((c) => c.text ?? '').join('\n')
          if (isError) throw new Error(text)
          return { content: text, summary: String(_meta?.[SUMMARY] ?? `Used ${name}`) }
        },
      })),
    }
  } catch (e) {
    close()
    throw e
  }
}
