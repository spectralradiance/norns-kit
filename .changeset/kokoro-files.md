---
'@norn-apps/speech-kokoro': minor
---

Keep the model in the Origin Private File System. Chromium (Chrome, Edge, Electron) refuses
Cache Storage entries much over 250 MB, so the 326 MB full-precision model used on the GPU was
never kept and downloaded again every session. The worker now stores model files in OPFS where
there is one, and clears Kokoro's old entries from Cache Storage.

Manage Kokoro's downloads from a settings page: `kokoroFiles()` lists, downloads (with progress),
cancels and deletes the model's variants and the voices where the engine reads them.
`hasWebGpu()` tells which variant the engine will use on this device.
