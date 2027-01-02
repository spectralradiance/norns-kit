// Writing down what's being said while it's being said, by doing the last part of it again and again.

import { RATE } from './turnDetector.ts'

/** New sound that's worth another look. */
const MORE = 0.6 * RATE
/** The part done again is no longer than this. Whisper hears half a minute at most. */
const LONGEST = 24 * RATE
/** After a pause, a part this long is left as it is. */
const ENOUGH = 8 * RATE

export class Live {
  /** What won't be looked at again, and how far into the turn that goes. */
  private settled = ''
  private from = 0
  private seen = 0
  /** How long the last look took, which leaves the graphics card that long to others. */
  private took = 0
  private looked = -Infinity
  private readonly now: () => number

  constructor(now: () => number = () => performance.now()) {
    this.now = now
  }

  /** All that's been said up to a pause, which has just been written down. */
  paused(text: string, upTo: number) {
    this.seen = upTo
    if (upTo - this.from < ENOUGH) return
    this.settled = text.trim()
    this.from = upTo
  }

  /** What's been said so far, if there's enough more of it to look at again. */
  async next(
    soFar: (from: number) => Float32Array<ArrayBuffer> | null,
    write: (said: Float32Array<ArrayBuffer>) => Promise<string>,
  ): Promise<string | undefined> {
    const started = this.now()
    if (started - this.looked < this.took) return
    const said = soFar(this.from)
    if (!said || this.from + said.length - this.seen < MORE) return
    this.seen = this.from + said.length
    const text = `${this.settled} ${(await write(said)).trim()}`.trim()
    this.looked = this.now()
    this.took = this.looked - started
    if (said.length > LONGEST) {
      this.settled = text
      this.from = this.seen
    }
    return text
  }
}
