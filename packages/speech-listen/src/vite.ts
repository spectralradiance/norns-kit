import type { Plugin } from 'vite'

/**
 * For `worker.plugins`, when an app has a worker of its own that imports speech-kokoro's. That package
 * says none of its files do anything by being imported, so its worker would be left out of a build.
 */
export const keepSpeaking = (): Plugin => ({
  name: 'norn-apps-keep-speaking',
  transform: (code, id) =>
    /speech-kokoro\/dist\/worker\.js/.test(id.replaceAll('\\', '/'))
      ? { code, map: null, moduleSideEffects: true }
      : undefined,
})
