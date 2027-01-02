// Passes the microphone's sound to the page in frames of the size the voice detector reads. It's
// an audio worklet, which is loaded as it is, so it imports nothing.

declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

/** FRAME in turnDetector.ts. */
const SAMPLES = 512

class Mic extends AudioWorkletProcessor {
  private frame = new Float32Array(SAMPLES)
  private filled = 0

  process([[channel]]: Float32Array[][]) {
    if (!channel) return true
    for (let at = 0; at < channel.length;) {
      const part = channel.subarray(at, at + SAMPLES - this.filled)
      this.frame.set(part, this.filled)
      this.filled += part.length
      at += part.length
      if (this.filled < SAMPLES) continue
      this.port.postMessage(this.frame, [this.frame.buffer])
      this.frame = new Float32Array(SAMPLES)
      this.filled = 0
    }
    return true
  }
}

registerProcessor('norns-mic', Mic)
