// For a speech worker whose models come from the app itself, and not from Hugging Face.

import { env } from '@huggingface/transformers'

const HUB = /^https:\/\/huggingface\.co\/(.+?)\/resolve\/[^/]+\/(.+)$/

/** Asks for every model file at `base`, ending in '/', whatever address it was written to ask. */
export function modelsFrom(base: string): void {
  const whole = self.fetch.bind(self)
  self.fetch = (input, init) => {
    const found = HUB.exec(input instanceof Request ? input.url : String(input))
    return found ? whole(`${base}${found[1]}/${found[2]}`) : whole(input, init)
  }
  // They're on the disk already, so the browser needn't keep copies of its own.
  env.useBrowserCache = false
  Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined })
}
