import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { HistoryEntry } from './entries.ts'
import { runTool, type Tool } from './tools.ts'

/** The versions of the protocol this speaks; for what it does, they're all alike. */
export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

/** Where a result has its line for people, which an assistant isn't shown. */
export const SUMMARY = 'norn-apps/summary'

export interface ServeOptions {
  /** The app, as the history names it. */
  app: string
  version: string
  /** What an assistant should know before using the tools. */
  instructions: string
  tools: readonly Tool[]
  /** Keeps what was done. Left out when whoever asks keeps it. */
  keep?: (entry: HistoryEntry) => Promise<void>
  input?: Readable
  output?: Writable
}

interface Message {
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

/**
 * Offers an app's tools to Claude, or any other assistant that speaks the Model Context Protocol,
 * over this program's input and output: a line of JSON for each message. It only answers what it's
 * asked and opens no port. Ends when the input does.
 */
export async function serveTools({
  app,
  version,
  instructions,
  tools,
  keep,
  input = process.stdin,
  output = process.stdout,
}: ServeOptions): Promise<void> {
  const send = (message: object) =>
    void output.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  let by = 'An assistant'

  const answer = async (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'initialize': {
        const client = params.clientInfo as { name?: string; title?: string } | undefined
        by = client?.title || client?.name || by
        const asked = params.protocolVersion as string
        return {
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: app, version },
          instructions,
        }
      }
      case 'ping':
        return {}
      case 'tools/list':
        return {
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: { ...t.input, additionalProperties: false },
            annotations: { readOnlyHint: !t.changes, destructiveHint: false, openWorldHint: false },
          })),
        }
      case 'tools/call': {
        const { content, isError, entry } = await runTool(
          tools,
          String(params.name),
          params.arguments ?? {},
          { app, by },
        )
        let text = content
        try {
          await keep?.(entry)
        } catch (e) {
          console.error('History:', e)
          text += '\n\n(This couldn’t be written to the AI history.)'
        }
        return {
          content: [{ type: 'text', text }],
          isError,
          _meta: { [SUMMARY]: entry.summary },
        }
      }
    }
    return undefined
  }

  // One at a time, in order, so two changes to the same thing don't cross.
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue
    let message: Message
    try {
      message = JSON.parse(line) as Message
    } catch {
      send({ id: null, error: { code: -32700, message: 'That isn’t JSON.' } })
      continue
    }
    // What has no id, or no method, wants no answer.
    if (message?.id === undefined || !message.method) continue
    try {
      const result = await answer(message.method, message.params ?? {})
      send(
        result
          ? { id: message.id, result }
          : { id: message.id, error: { code: -32601, message: `No method ${message.method}.` } },
      )
    } catch (e) {
      console.error(e)
      send({ id: message.id, error: { code: -32603, message: 'Something went wrong.' } })
    }
  }
}
