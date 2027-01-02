import { CLOSED, loudness, type Mouth, mouthFor } from './mouth.ts'
import { type Passage, passage, PLAIN, type Sound } from './sound.ts'

export interface Voice {
  /**
   * Hears everything played in this context from now on, and gives the context back. It's for
   * engines that make their own sound: `createAudioContext: () => voice.hear(new AudioContext())`.
   */
  hear(context: AudioContext): AudioContext
  /** Hears this sound, which still has to be connected to the speakers. It's left as it is. */
  listen(source: AudioNode): void
  /** The mouth for what's coming out of the speakers now. */
  mouth(): Mouth
  /**
   * How much what's played in a context it hears is disturbed, from 0, which is not at all, to 1:
   * its pitch wanders, now and then it skips, saying a moment of sound again, and for a few seconds at
   * a time it sounds like a machine. No word is lost.
   */
  disturb(amount: number): void
  /** Makes what's played in a context it hears sound like this, from the next sound on. */
  sound(like: Sound): void
  /** 1 as it skips, and down to 0 soon after, for a face to break up with it. */
  jolt(): number
}

/** Quieter than this is silence, whoever is speaking. */
const FLOOR = -65
/** In seconds. Sound waits this long, so that its pitch can go up as well as down. */
const WAIT = 0.05
/** Each way the pitch wanders: how often a second, and how far, in seconds of waiting. */
const WANDERS = [
  [0.23, 0.032],
  [0.61, 0.005],
] as const
/** How much of a machine it is for a while, and how long that lasts, in seconds. */
const TURNED = 1
const LASTS = [1.1, 2.6] as const
/** Skips put the voice behind. It never gets further behind than this. */
const BEHIND = 0.25
const JOLT = 0.3

interface Disturbed {
  context: AudioContext
  wait: DelayNode
  gate: GainNode
  depths: GainNode[]
  speakers: AudioNode
  through: Passage
  behind: number
  skipped: number
  /** When it may next skip. */
  skips: number
  /** When it next turns into a machine, and when it's itself again. */
  turns: number
  back: number
}

/** Follows a voice by its sound. It keeps none. */
export function createVoice(): Voice {
  let hearing: { analyser: AnalyserNode; delay: DelayNode } | undefined
  let played: Disturbed | undefined
  let amount = 0
  let like = PLAIN
  let spectrum = new Float32Array(0)
  let loudest = FLOOR

  const listen = (source: AudioNode) => {
    const { context } = source
    const analyser = new AnalyserNode(context, { fftSize: 1024, smoothingTimeConstant: 0 })
    const delay = new DelayNode(context, { maxDelayTime: 1 })
    source.connect(delay).connect(analyser)
    spectrum = new Float32Array(analyser.frequencyBinCount)
    loudest = FLOOR
    hearing = { analyser, delay }
  }

  /** Makes the sound wait this much longer than it has to, with a dip so that it doesn't click. */
  const wait = (it: Disturbed, behind: number, at: number) => {
    it.gate.gain.setValueAtTime(1, at)
    it.gate.gain.linearRampToValueAtTime(0, at + 0.004)
    it.wait.delayTime.setValueAtTime(WAIT + behind, at + 0.004)
    it.gate.gain.linearRampToValueAtTime(1, at + 0.009)
    it.behind = behind
  }

  const between = ([from, to]: readonly [number, number]) => from + Math.random() * (to - from)
  const mayTurn = (it: Disturbed, loud: number) => {
    const now = it.context.currentTime
    if (it.back && (now > it.back || !amount)) {
      it.through.turn(0)
      it.back = 0
      it.turns = now + between([2, 5]) / (amount + 0.15)
    }
    if (!amount || it.back || loud < FLOOR) return
    // Soon after it begins to talk, so that even a short answer has it.
    if (now > it.turns + 20 || !it.turns) it.turns = now + between([0.8, 3])
    if (now < it.turns) return
    it.back = now + between(LASTS)
    it.through.turn(TURNED)
  }

  const maySkip = (it: Disturbed, loud: number) => {
    const now = it.context.currentTime
    if (now < it.skipped + 0.2) return
    if (loud < FLOOR) {
      // Nothing is being said, so it can catch up unheard.
      if (it.behind) wait(it, 0, now)
      return
    }
    if (!amount) return
    // Twice a minute with a few glitches, and every five seconds or so with all of them.
    if (!it.skips || now > it.skips + 20) it.skips = now + between([3, 7]) / amount
    if (now < it.skips) return
    it.skips = 0
    const long = 0.05 + Math.random() * 0.06
    const times = Math.random() < 0.4 ? 2 : 1
    if (it.behind + long * times > BEHIND) return
    for (let n = 0; n < times; n++) wait(it, it.behind + long, now + n * long)
    it.skipped = now
  }

  return {
    listen,
    hear(context) {
      const all = new GainNode(context)
      const waiting = new DelayNode(context, { maxDelayTime: 1, delayTime: WAIT })
      const gate = new GainNode(context)
      all.connect(waiting).connect(gate)
      const speakers = context.destination
      const through = passage(context, like, speakers)
      gate.connect(through.into)
      through.open(true)
      // Sound that waits longer and longer is lower, and higher as it waits less.
      const depths = WANDERS.map(([often, far]) => {
        const wander = new OscillatorNode(context, { frequency: often })
        const depth = new GainNode(context, { gain: far * amount })
        wander.connect(depth).connect(waiting.delayTime)
        wander.start()
        return depth
      })
      played = {
        context,
        wait: waiting,
        gate,
        depths,
        speakers,
        through,
        behind: 0,
        skipped: -10,
        skips: 0,
        turns: 0,
        back: 0,
      }
      // Engines connect what they play to `destination`, and some have no way to be told of another.
      Object.defineProperty(context, 'destination', { value: all, configurable: true })
      const make = context.createBufferSource.bind(context)
      context.createBufferSource = () => {
        const source = make()
        source.playbackRate.value = like.pitch
        return source
      }
      listen(gate)
      return context
    },
    disturb(to) {
      amount = Math.min(1, Math.max(0, to))
      played?.depths.forEach(({ gain }, i) =>
        gain.setTargetAtTime(WANDERS[i][1] * amount, played!.context.currentTime, 0.3),
      )
    },
    sound(to) {
      if (to === like) return
      like = to
      if (!played) return
      const was = played.through
      const next = passage(played.context, to, played.speakers)
      played.gate.connect(next.into)
      played.back = 0
      was.open(false)
      next.open(true)
      played.through = next
      setTimeout(() => was.remove(), 2000)
    },
    jolt() {
      if (!played || played.context.state !== 'running') return 0
      const late = hearing?.delay.delayTime.value ?? 0
      const since = played.context.currentTime - played.skipped - late
      const skips = since < 0 ? 0 : Math.max(0, 1 - since / JOLT)
      // It's never quite whole while it's a machine.
      return Math.max(skips, played.back ? 0.22 : 0)
    },
    mouth() {
      if (!hearing) return CLOSED
      const { analyser, delay } = hearing
      const context = analyser.context as AudioContext
      if (context.state !== 'running') return CLOSED
      // Speakers, and wireless ones above all, are heard later than the sound is made.
      const late = Math.min(1, context.outputLatency || 0)
      if (Math.abs(late - delay.delayTime.value) > 0.02) delay.delayTime.value = late
      analyser.getFloatFrequencyData(spectrum)
      const loud = loudness(spectrum)
      if (played) {
        mayTurn(played, loud)
        maySkip(played, loud)
      }
      // Rises at once with a louder voice, and forgets it slowly.
      loudest = Math.max(loud, loudest - 0.02, FLOOR + 20)
      return loud < FLOOR ? CLOSED : mouthFor(spectrum, context.sampleRate, loudest)
    },
  }
}
