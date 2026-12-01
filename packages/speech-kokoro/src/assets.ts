/**
 * Where the Vite plugin serves ONNX Runtime's files, under the app's base. In the page, pass
 * `new URL(KOKORO_ASSETS, document.baseURI).href` to the engine as `assets`.
 */
export const KOKORO_ASSETS = 'kokoro-ort/'
