---
'@norn-apps/speech-listen': minor
---

First release: listening on the device, from Verdandi. Silero notices when someone is talking and
Whisper writes down what they said, in a worker. `createEar` opens the microphone and reports what it
hears; helpers clean the words, and tell echoes and a bare "stop" from something said.

It can hear what the computer plays as well, as the others on a call, apart from the microphone.

`/models` keeps speech models, for speaking too, in one folder that the Norn apps on a computer share.
