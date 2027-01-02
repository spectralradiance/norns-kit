// Makes one voice into several, by what it passes through on its way to the speakers.

import { chance } from './glitch.ts'
import type { Kind } from './heads.ts'
import type { LookName } from './looks.ts'

/** What's done to a voice. All but the pitch and the tones go from 0, which is nothing, to 1. */
export interface Sound {
  /**
   * Higher or lower, and as from someone smaller or larger: 1 is as it was. It changes how fast the
   * voice is too, so ask the engine for it at `speed / pitch`.
   */
  pitch: number
  /** Its low and high tones, louder or softer, in decibels. */
  low: number
  high: number
  /** As over a radio or a telephone. */
  thin: number
  /** As two or three people saying it together. */
  double: number
  /** As through something hollow and made of metal. */
  metal: number
  /** A burr. */
  rough: number
  /** Torn and grinding, as from a dry throat, more at some moments than at others. */
  rasp: number
  /** A whisper with it, saying the same. */
  whisper: number
  /** As an old computer says it: on one electronic tone, in coarse steps. */
  machine: number
  /** That tone, in hertz. It's for when it only sounds like one for a moment, too. */
  tone: number
  /** How large the place sounds, and how much of that is heard. */
  hall: number
  echo: number
}

export const PLAIN: Sound = {
  pitch: 1,
  low: 0,
  high: 0,
  thin: 0,
  double: 0,
  metal: 0,
  rough: 0,
  rasp: 0,
  whisper: 0,
  machine: 0,
  tone: 130,
  hall: 0.2,
  echo: 0,
}

/** A voice for each face and each of the angel's looks. */
export const sounds: Record<LookName | Exclude<Kind, 'angel'>, Sound> = {
  // Clear and near, with a shimmer.
  code: { ...PLAIN, tone: 196, pitch: 1.05, high: 3, double: 0.35, echo: 0.06 },
  // Lower and level, a little of it machine.
  shell: { ...PLAIN, tone: 147, pitch: 0.92, low: 2, metal: 0.22, double: 0.12 },
  // Small and close, from an old set.
  signal: { ...PLAIN, tone: 220, pitch: 1.13, thin: 0.55, whisper: 0.22, echo: 0.05 },
  // Deep and slow in a great hall, and something whispers with her.
  hel: {
    ...PLAIN,
    tone: 98,
    pitch: 0.8,
    low: 4,
    high: -2,
    rasp: 0.4,
    whisper: 0.5,
    double: 0.2,
    hall: 0.9,
    echo: 0.2,
  },
  rei: { ...PLAIN, tone: 196, pitch: 1.04, low: -2, whisper: 0.12, hall: 0.35 },
  motoko: { ...PLAIN, tone: 139, pitch: 0.93, low: 2, metal: 0.18, double: 0.1 },
  lain: { ...PLAIN, tone: 208, pitch: 1.1, thin: 0.5, whisper: 0.2, echo: 0.06 },
  human: PLAIN,
  wolf: { ...PLAIN, tone: 73, pitch: 0.74, low: 5, high: -3, rough: 0.3 },
  // From deep under water, and very large.
  serpent: { ...PLAIN, tone: 65, pitch: 0.77, low: 5, whisper: 0.35, hall: 0.8, echo: 0.14 },
  robot: { ...PLAIN, machine: 0.75, tone: 110, thin: 0.2, metal: 0.3 },
}

export interface Passage {
  into: AudioNode
  /** Lets it be heard or not, over a moment. */
  open(yes: boolean): void
  /** Makes it sound like a machine at least this much, from now on. */
  turn(machine: number): void
  remove(): void
}

const BENT = Float32Array.from({ length: 1025 }, (_, i) => {
  const x = i / 512 - 1
  return x < 0 ? Math.tanh(x * 3.2) * 0.45 : Math.tanh(x * 7) * 0.32
})

/** Builds what a voice passes through, and connects it to `to`. */
export function passage(context: BaseAudioContext, sound: Sound, to: AudioNode): Passage {
  const starts: AudioScheduledSourceNode[] = []
  const gain = (value: number) => new GainNode(context, { gain: value })
  const filter = (type: BiquadFilterType, frequency: number, more: BiquadFilterOptions = {}) =>
    new BiquadFilterNode(context, { type, frequency, ...more })
  /** Something that goes up and down, connected to what it moves. */
  const wave = (frequency: number, by: number, what: AudioParam) => {
    const source = new OscillatorNode(context, { frequency })
    source.connect(gain(by)).connect(what)
    source.start()
    starts.push(source)
  }

  const into = gain(1)
  const out = gain(0)
  // Several sounds together are louder than one, and mustn't be too loud.
  const even = new DynamicsCompressorNode(context, { threshold: -14, ratio: 6, release: 0.15 })
  out.connect(to)

  let voice: AudioNode = into
  const through = (node: AudioNode) => {
    voice.connect(node)
    voice = node
  }
  const top = context.sampleRate / 2
  if (sound.low) through(filter('lowshelf', 240, { gain: sound.low }))
  if (sound.high) through(filter('highshelf', 4200, { gain: sound.high }))
  if (sound.thin) {
    through(filter('highpass', 60 + 380 * sound.thin))
    through(filter('lowpass', Math.min(top * 0.9, 9500 - 6400 * sound.thin)))
    through(filter('peaking', 1700, { gain: 7 * sound.thin, Q: 0.8 }))
  }
  if (sound.rough) {
    const shaken = gain(1 - sound.rough / 2)
    wave(43, sound.rough / 2, shaken.gain)
    through(shaken)
  }
  if (sound.rasp) {
    const torn = gain(1)
    // Its folds don't meet evenly, so that its loudness flutters, and not in time.
    const flutter = new AudioBufferSourceNode(context, {
      buffer: noiseOf(context, 3.1),
      loop: true,
    })
    flutter
      .connect(filter('bandpass', 38, { Q: 0.7 }))
      .connect(gain(9 * sound.rasp))
      .connect(torn.gain)
    flutter.start()
    starts.push(flutter)
    voice.connect(torn)
    // It's louder than it was, and mustn't crackle.
    const mixed = gain(1 / (1 + 1.5 * sound.rasp))
    torn.connect(gain(1 - 0.35 * sound.rasp)).connect(mixed)
    // Bent out of shape, and more on one side, which a throat does too.
    const bent = new WaveShaperNode(context, { curve: BENT, oversample: '4x' })
    const comes = gain(0.6 * sound.rasp)
    wave(0.31, 0.25 * sound.rasp, comes.gain)
    wave(0.83, 0.15 * sound.rasp, comes.gain)
    torn.connect(filter('highpass', 220)).connect(gain(5)).connect(bent)
    bent.connect(filter('lowpass', 5200)).connect(comes).connect(mixed)
    voice = mixed
  }
  const own = gain(1 - 0.7 * sound.machine)
  const made = gain(sound.machine)
  machine(context, voice, sound.tone, starts).connect(made)
  voice.connect(own)
  const both = gain(1)
  own.connect(both)
  made.connect(both)
  const wasPlain = voice === into
  voice = both
  // A voice that's left as it is goes straight through.
  const plain =
    !(sound.double || sound.metal || sound.whisper || sound.echo || sound.machine) && wasPlain
  if (plain) voice.connect(out)
  else voice.connect(even).connect(out)

  if (sound.double)
    for (const [late, often] of [
      [0.017, 0.37],
      [0.029, 0.23],
    ]) {
      const other = new DelayNode(context, { delayTime: late })
      wave(often, 0.0035, other.delayTime)
      voice
        .connect(other)
        .connect(gain(sound.double * 0.7))
        .connect(even)
    }
  if (sound.metal) {
    const pipe = new DelayNode(context, { delayTime: 0.0078 })
    voice.connect(pipe).connect(gain(0.62)).connect(pipe)
    pipe.connect(gain(sound.metal * 0.8)).connect(even)
  }
  if (sound.whisper) whisper(context, voice, starts).connect(gain(sound.whisper)).connect(even)
  if (sound.echo) {
    const hall = new ConvolverNode(context, { buffer: hallOf(context, 0.3 + sound.hall * 1.5) })
    voice.connect(filter('highpass', 180)).connect(hall)
    hall.connect(gain(sound.echo * 2)).connect(even)
  }

  return {
    into,
    open: (yes) => out.gain.setTargetAtTime(yes ? 1 : 0, context.currentTime, 0.04),
    turn(much) {
      // A torn voice is hard enough to follow already.
      const to = Math.max(sound.machine, much * (1 - 1.5 * sound.rasp))
      own.gain.setTargetAtTime(1 - 0.7 * to, context.currentTime, 0.03)
      made.gain.setTargetAtTime(to, context.currentTime, 0.03)
    },
    remove() {
      for (const source of starts) source.stop()
      into.disconnect()
      out.disconnect()
    },
  }
}

/** So that the machine is as loud as the voice it's made from. */
const LOUD = 62
const STEPS = Float32Array.from({ length: 4097 }, (_, i) => Math.round((i / 2048 - 1) * 14) / 14)

/** One electronic tone, and a hiss for what has none, shaped in bands as the voice is. */
function machine(
  context: BaseAudioContext,
  voice: AudioNode,
  tone: number,
  starts: AudioScheduledSourceNode[],
) {
  const many = Math.floor(7000 / tone)
  const sines = new Float32Array(many + 1)
  const cosines = Float32Array.from(sines, (_, i) => (i ? 1 : 0))
  const buzz = new OscillatorNode(context, {
    frequency: tone,
    periodicWave: new PeriodicWave(context, { real: cosines, imag: sines }),
  })
  const hiss = new AudioBufferSourceNode(context, { buffer: noiseOf(context, 1.9), loop: true })
  for (const source of [buzz, hiss]) {
    source.start()
    starts.push(source)
  }
  const all = new GainNode(context, { gain: 1 })
  const bands = 16
  for (let i = 0; i < bands; i++) {
    const frequency = 170 * (7200 / 170) ** (i / (bands - 1))
    const band = { type: 'bandpass' as const, frequency, Q: 5 }
    const size = new WaveShaperNode(context, { curve: new Float32Array([1, 0, 1]) })
    const smooth = new BiquadFilterNode(context, { type: 'lowpass', frequency: 30 })
    const level = new GainNode(context, { gain: 0 })
    const from = new BiquadFilterNode(context, band)
    buzz.connect(new GainNode(context, { gain: frequency > 3600 ? 0.5 : 1 })).connect(from)
    hiss.connect(new GainNode(context, { gain: frequency > 2600 ? 0.5 : 0.03 })).connect(from)
    voice.connect(new BiquadFilterNode(context, band)).connect(size).connect(smooth)
    smooth
      .connect(new GainNode(context, { gain: LOUD * Math.sqrt(130 / tone) * (1 + i * 0.12) }))
      .connect(level.gain)
    from.connect(level).connect(all)
  }
  const coarse = new WaveShaperNode(context, { curve: STEPS })
  const quieter = new GainNode(context, { gain: 0.72 })
  all.connect(coarse).connect(quieter)
  return quieter
}

/** Noise, shaped from moment to moment as the voice is, in bands: the same words without a tone. */
function whisper(context: BaseAudioContext, voice: AudioNode, starts: AudioScheduledSourceNode[]) {
  const all = new GainNode(context, { gain: 1 })
  const noise = new AudioBufferSourceNode(context, { buffer: noiseOf(context, 2.3), loop: true })
  const bands = 11
  for (let i = 0; i < bands; i++) {
    const frequency = 320 * (8200 / 320) ** (i / (bands - 1))
    const band = { type: 'bandpass' as const, frequency, Q: 3.6 }
    const size = new WaveShaperNode(context, { curve: new Float32Array([1, 0, 1]) })
    const smooth = new BiquadFilterNode(context, { type: 'lowpass', frequency: 24 })
    const level = new GainNode(context, { gain: 0 })
    // Higher bands are faint in a voice and strong in a whisper.
    const strength = new GainNode(context, { gain: 7 + i * 2.2 })
    voice.connect(new BiquadFilterNode(context, band)).connect(size).connect(smooth)
    smooth.connect(strength).connect(level.gain)
    noise.connect(new BiquadFilterNode(context, band)).connect(level).connect(all)
  }
  noise.start()
  starts.push(noise)
  return all
}

function noiseOf(context: BaseAudioContext, seconds: number) {
  const buffer = context.createBuffer(1, seconds * context.sampleRate, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = chance(i, 1, 41) * 2 - 1
  return buffer
}

/** How a place answers a clap: noise that fades. */
function hallOf(context: BaseAudioContext, seconds: number) {
  const buffer = noiseOf(context, seconds)
  const samples = buffer.getChannelData(0)
  let dull = 0
  for (let i = 0; i < samples.length; i++) {
    const at = i / samples.length
    // Its high tones fade first.
    dull += (samples[i] - dull) * (0.75 - 0.6 * at)
    samples[i] = dull * (1 - at) ** 3.2
  }
  return buffer
}
