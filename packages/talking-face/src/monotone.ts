// A voice on one electronic note, as an old computer's. It runs beside the page, on the sound itself.
//
// A moment of the voice is taken for each beat of the note, and its parts are set to begin together.
// What's left is how it's shaped, which is the words, at the pitch of the beats. Nothing is added, so
// it's as clear as the voice was, and it's kept as loud.

declare const sampleRate: number
declare const registerProcessor: (name: string, what: unknown) => void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

/** Seconds of voice in each beat: short, so that the pitch it had isn't heard. */
const MOMENT = 0.016
/** Hisses are above this, and have no pitch to change. */
const HISS = 4500

/** A beat that's too loud is rounded off, and doesn't crackle. */
const soft = (x: number) =>
  Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((Math.abs(x) - 0.6) / 0.35))

/** In place, for a power of two. */
function turn(re: Float32Array, im: Float32Array, back: boolean) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i >= j) continue
    ;[re[i], re[j]] = [re[j], re[i]]
    ;[im[i], im[j]] = [im[j], im[i]]
  }
  for (let size = 2; size <= n; size *= 2) {
    const step = ((back ? 2 : -2) * Math.PI) / size
    for (let k = 0; k < size / 2; k++) {
      const [c, s] = [Math.cos(step * k), Math.sin(step * k)]
      for (let i = k; i < n; i += size) {
        const j = i + size / 2
        const [x, y] = [re[j] * c - im[j] * s, re[j] * s + im[j] * c]
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  }
}

/** The same without the worklet, for one stream of samples. */
export class Monotone {
  #n: number
  #hop: number
  #window: Float32Array
  #phase: Float32Array
  #past: Float32Array
  #coming: Float32Array
  #re: Float32Array
  #im: Float32Array
  #at = 0
  #next = 0
  #low = [0, 0, 0, 0]
  #b: [number, number, number, number, number]

  constructor(rate: number, tone: number) {
    const long = Math.round(rate * MOMENT)
    this.#n = 2 ** Math.ceil(Math.log2(long * 1.4))
    this.#hop = rate / tone
    this.#window = Float32Array.from(
      { length: long },
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / long),
    )
    // Not quite together: a click would be all that's heard of them.
    this.#phase = Float32Array.from({ length: this.#n / 2 + 1 }, (_, k) => {
      const f = (k * rate) / this.#n
      return -2 * Math.PI * (0.0018 * f - (0.0018 * f * f) / (2 * 6000)) * (f < 6000 ? 1 : 0)
    })
    this.#past = new Float32Array(this.#n * 2)
    this.#coming = new Float32Array(this.#n * 4)
    this.#re = new Float32Array(this.#n)
    this.#im = new Float32Array(this.#n)
    // What's below the hisses.
    const w = (2 * Math.PI * Math.min(HISS, rate * 0.45)) / rate
    const a = Math.sin(w) / Math.SQRT2
    const all = 1 + a
    const b = (1 - Math.cos(w)) / 2 / all
    this.#b = [b, 2 * b, b, (-2 * Math.cos(w)) / all, (1 - a) / all]
  }

  #beat() {
    const [re, im, n, window] = [this.#re, this.#im, this.#n, this.#window]
    re.fill(0)
    im.fill(0)
    const long = window.length
    let loud = 0
    for (let i = 0; i < long; i++) {
      const x =
        this.#past[(this.#at - long + i + this.#past.length * 2) % this.#past.length] * window[i]
      re[i] = x
      loud += x * x
    }
    if (loud < 1e-9) return
    turn(re, im, false)
    for (let k = 0; k <= n / 2; k++) {
      const size = Math.hypot(re[k], im[k])
      re[k] = size * Math.cos(this.#phase[k])
      im[k] = k && k < n / 2 ? size * Math.sin(this.#phase[k]) : 0
      if (!k || k === n / 2) continue
      re[n - k] = re[k]
      im[n - k] = -im[k]
    }
    turn(re, im, true)
    let now = 0
    for (let i = 0; i < n; i++) now += (re[i] / n) ** 2
    // As loud as it was: a window lets through three eighths.
    const by = Math.min(6, Math.sqrt((loud / (0.375 * long)) * (this.#hop / (now + 1e-12)))) / n
    const many = this.#coming.length
    for (let i = 0; i < n; i++) {
      // It began in the middle, and what comes before that is at the end.
      const to = (this.#at + i) % many
      this.#coming[to] += re[(i + n - (n >> 2)) % n] * by
    }
  }

  /** `much` is how much of it is heard instead of the voice, from 0 to 1. */
  run(from: Float32Array, to: Float32Array, much: (i: number) => number) {
    const [past, coming, low, [b0, b1, b2, a1, a2]] = [this.#past, this.#coming, this.#low, this.#b]
    // The voice waits for it, so that they're never heard one after the other.
    const late = Math.round(this.#window.length / 2) + (this.#n >> 2)
    for (let i = 0; i < from.length; i++) {
      past[this.#at % past.length] = from[i]
      this.#next--
      if (this.#next <= 0) {
        this.#beat()
        this.#next += this.#hop
      }
      const voice = past[(this.#at - late + past.length * 2) % past.length]
      const under = b0 * voice + b1 * low[0] + b2 * low[1] - a1 * low[2] - a2 * low[3]
      low[1] = low[0]
      low[0] = voice
      low[3] = low[2]
      low[2] = under
      const at = this.#at % coming.length
      const m = much(i)
      to[i] = voice - m * under + m * soft(coming[at])
      coming[at] = 0
      // A whole number of turns of both, so that it never grows too large to be exact.
      this.#at = (this.#at + 1) % coming.length
    }
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor(
    'monotone',
    class extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [{ name: 'much', defaultValue: 0, minValue: 0, maxValue: 1 }]
      }
      #voice: Monotone
      #on = true
      constructor({ processorOptions: { tone } }: { processorOptions: { tone: number } }) {
        super()
        this.#voice = new Monotone(sampleRate, tone)
        this.port.onmessage = () => (this.#on = false)
      }
      process(
        [[from]]: Float32Array[][],
        [[to]]: Float32Array[][],
        { much }: { much: Float32Array },
      ) {
        this.#voice.run(from ?? new Float32Array(to.length), to, (i) => much[i] ?? much[0])
        return this.#on
      }
    },
  )
}
