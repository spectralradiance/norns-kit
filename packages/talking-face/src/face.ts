import { disturb, type Frame, LAYERS } from './glitch.ts'
import { floating, SIZES, type Floating } from './depth.ts'
import { heads, type Kind, type Pose } from './heads.ts'
import { type Look, lookAt, type LookName, looks, passing } from './looks.ts'
import { look, picture, type Picture } from './light.ts'
import { CLOSED, type Mouth, toward } from './mouth.ts'

export type Doing = 'resting' | 'listening' | 'thinking' | 'speaking'

export interface FaceOptions {
  kind: Kind
  /** The mouth to show now, asked for with each picture: `voice.mouth`, from `createVoice`. */
  mouth?: () => Mouth
  /** How hard the voice is skipping, for it to break up with: `voice.jolt`. */
  jolt?: () => number
  /** What it's doing, which shows in how it holds its head and where it looks. */
  doing?: Doing
  /** How much it breaks up: 0 for not at all, to 1. By default 0.5. */
  glitch?: number
  /** How many lines of characters it's made of. By default 46, or 58 for the angel. */
  lines?: number
  /** For the angel: one of its looks. When this changes, it becomes the other over some seconds. By
   * default it passes slowly between them all. */
  look?: LookName
}

export interface ShownFace {
  /** Changes some of the options. */
  set(options: Partial<FaceOptions>): void
  /** Stops drawing it. */
  remove(): void
}

const FONT = "'Cascadia Mono', Consolas, Menlo, 'DejaVu Sans Mono', monospace"
/** A line's height for a character's width, a little tighter than in text. */
const TALL = 1.7
/** Seconds in which it becomes another. */
const BECOMES = 7
const STRENGTH = [0.5, 0.68, 0.84, 1]
const SHEER = [0.3, 0.5, 0.78, 1]

/**
 * Draws a face in this canvas, as large as CSS makes it, until it's removed. It's drawn in the
 * canvas's `color`; `--face-accent` is for its eyes, and `--face-ghost-1` and `-2` for what shows
 * beside it as it breaks up.
 */
export function showFace(canvas: HTMLCanvasElement, options: FaceOptions): ShownFace {
  let now = { ...options }
  const context = canvas.getContext('2d')!
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  // Each face has its own time, so that two aren't in step.
  const began = performance.now() - Math.random() * 60_000
  const shownAt = performance.now()
  let mouth = CLOSED
  let pose: Pose = { ...CLOSED, ...restOf(now.kind), roll: 0, eyes: 1, lookX: 0, lookY: 0 }
  let wanted: LookName | undefined
  let becoming: { from: Look; since: number } = { from: looks.code, since: -99 }
  let blink = 2
  /** How far its streams have run, which isn't always as fast. */
  let flow = 50
  let last = 0
  let view: Picture | undefined
  let frame: number

  const tick = (at: number) => {
    frame = requestAnimationFrame(tick)
    const since = (at - last) / 1000
    const calm = now.doing !== 'speaking' && mouth.open + mouth.teeth < 0.02
    // Often enough for lips, and less when nothing is being said.
    if (since < (calm ? 1 / 12 : heads[now.kind].glows ? 1 / 20 : 1 / 26) - 0.004) return
    last = at
    const time = (at - began) / 1000
    const seconds = Math.min(since, 0.2)
    mouth = toward(mouth, now.mouth?.() ?? CLOSED, seconds)
    if (time > blink + 0.16) blink = time + 2 + Math.random() * 4.5
    const aim = aimOf(now.kind, now.doing ?? 'resting', still.matches ? 0 : time, mouth)
    const ease = 1 - Math.exp(-seconds / 0.35)
    for (const key of ['yaw', 'pitch', 'roll', 'lookX', 'lookY'] as const)
      pose[key] += (aim[key] - pose[key]) * ease
    const clock = (at - shownAt) / 1000
    if (now.look !== wanted) {
      // The first is there at once.
      becoming = { from: pose.look ?? looks[now.look ?? 'code'], since: pose.look ? clock : -99 }
      wanted = now.look
    }
    let its = looks[now.look ?? 'code']
    if (!still.matches)
      its = now.look
        ? passing(becoming.from, its, (clock - becoming.since) / BECOMES, clock)
        : lookAt(clock)
    if (!still.matches) flow += seconds * its.speed
    pose = { ...pose, look: its, ...mouth, eyes: time > blink ? 0.05 : 1 }
    draw(still.matches ? 0 : (now.glitch ?? 0.5), time)
  }

  const draw = (glitch: number, time: number) => {
    const scale = devicePixelRatio || 1
    const [wide, high] = [canvas.clientWidth, canvas.clientHeight]
    if (!wide || !high) return
    const [w, h] = [Math.round(wide * scale), Math.round(high * scale)]
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
    const rows = Math.max(12, now.lines ?? heads[now.kind].lines ?? 46)
    const cellH = high / rows
    const size = measured(context, cellH / TALL)
    const cellW = cellH / TALL
    const columns = Math.floor(wide / cellW)
    if (!view || view.columns !== columns || view.rows !== rows) view = picture(columns, rows)
    look(view, heads[now.kind], pose, TALL)

    const style = getComputedStyle(canvas)
    const ink = style.color
    const lightInk = isLight(ink)
    const glows = heads[now.kind].glows
    const its = pose.look!
    const colors = glows ? its.colors : undefined
    const made = disturb(view, {
      time,
      glitch,
      lightInk,
      thinking: now.doing === 'thinking',
      jolt: now.jolt?.(),
      ...(glows && { flow, streams: its.streams, sway: its.sway }),
    })
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, wide, high)
    context.translate((wide - columns * cellW) / 2, 0)
    context.font = `${size}px ${FONT}`
    context.textBaseline = 'middle'
    const of = (name: string, other: string) => style.getPropertyValue(name).trim() || other
    let body: string | CanvasGradient = ink
    if (colors) {
      body = context.createLinearGradient(0, high * 0.1, 0, high * 0.95)
      colors.forEach(([hue, saturation, lightness], i) => {
        const wander = still.matches ? 0 : Math.sin(time * 0.21 + i * 1.3) * 12
        const color = colorOf([hue + wander, saturation, lightness], lightInk)
        const stop = i / (colors.length - 1)
        ;(body as CanvasGradient).addColorStop(stop, of(`--face-glow-${i + 1}`, color))
      })
    }
    paint(
      context,
      made,
      { cellW, cellH, glitch, time, ink: body, solid: glows ? its.solid : undefined },
      [
        glows ? colorOf(its.light, lightInk) : of('--face-accent', '#5fd7e6'),
        of('--face-ghost-1', '#ff4d8d'),
        of('--face-ghost-2', '#35c9ff'),
      ],
    )
    if (glows) {
      shine(context, { w, h, high, time, cellH, lightInk, glitch })
      const when = still.matches ? 0 : time
      surround(context, { w, h, scale, wide, high, size, time: when, yaw: pose.yaw, lightInk, its })
    }
  }

  frame = requestAnimationFrame(tick)
  return {
    set(changes) {
      now = { ...now, ...changes }
    },
    remove: () => cancelAnimationFrame(frame),
  }
}

/** Darker and greyer on a light page. */
const colorOf = ([hue, saturation, lightness]: readonly number[], lightInk: boolean) =>
  lightInk
    ? `hsl(${hue} ${saturation}% ${lightness}%)`
    : `hsl(${hue} ${saturation * 0.65}% ${lightness * 0.56}%)`

/** What floats around it. */
const FLOATING = {
  light: ['#7fe9ff', '#b9a2ff', '#ff9fdc', '#9dffcf', '#ff9a86'],
  dark: ['#0f7d9c', '#5f4bd0', '#a8327f', '#1f7a55', '#b0442f'],
}

/** Light spreads from it, and a soft band passes down it, as in something projected. */
function shine(
  context: CanvasRenderingContext2D,
  {
    w,
    h,
    high,
    time,
    cellH,
    lightInk,
    glitch,
  }: {
    w: number
    h: number
    high: number
    time: number
    cellH: number
    lightInk: boolean
    glitch: number
  },
) {
  context.save()
  if (glitch) {
    // Dims a little where the band is. Slowly, since it mustn't flash.
    const at = ((time * 0.16) % 1.4) - 0.2
    const band = context.createLinearGradient(0, (at - 0.14) * high, 0, (at + 0.14) * high)
    band.addColorStop(0, '#0000')
    band.addColorStop(0.5, `rgb(0 0 0 / ${0.25 + 0.3 * glitch})`)
    band.addColorStop(1, '#0000')
    context.globalCompositeOperation = 'destination-out'
    context.fillStyle = band
    context.fillRect(-w, 0, w * 3, high)
  }
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalCompositeOperation = lightInk ? 'lighter' : 'destination-over'
  context.globalAlpha = lightInk ? 0.85 : 0.45
  context.filter = `blur(${((cellH * h) / high) * 0.9}px)`
  context.drawImage(context.canvas, 0, 0)
  context.restore()
}

/** What's behind it and in front of it, each at its own depth. */
function surround(
  context: CanvasRenderingContext2D,
  {
    w,
    h,
    scale,
    wide,
    high,
    size,
    time,
    yaw,
    lightInk,
    its,
  }: {
    w: number
    h: number
    scale: number
    wide: number
    high: number
    size: number
    time: number
    yaw: number
    lightInk: boolean
    its: Look
  },
) {
  const all = floating(time, wide / high, yaw, its)
  const tints = FLOATING[lightInk ? 'light' : 'dark']
  const put = (which: Floating[]) => {
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const step of SIZES) {
      context.font = `${size * step * its.size}px ${FONT}`
      for (const { symbol, x, y, size: sized, opacity, tint } of which) {
        if (sized !== step || opacity < 0.02) continue
        context.globalAlpha = opacity
        context.fillStyle = tints[tint]
        context.fillText(symbol, wide / 2 + (x * high) / 2, ((y + 1) * high) / 2)
      }
    }
  }
  context.save()
  // An echo of it, larger and further back.
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalCompositeOperation = 'destination-over'
  context.globalAlpha = its.echo
  const by = 1.2
  const aside = (Math.sin(time * 0.31) * 0.05 - yaw * 0.16) * h
  context.drawImage(context.canvas, (w * (1 - by)) / 2 + aside, h * (1 - by) * 0.45, w * by, h * by)
  context.setTransform(scale, 0, 0, scale, 0, 0)
  put(all.filter(({ z }) => z < 0))
  wires(context, { wide, high, time, yaw, tints, strength: its.wires })
  context.globalCompositeOperation = 'source-over'
  put(all.filter(({ z }) => z >= 0))
  context.restore()
}

/** Wires hang across behind everything, and something passes along them. */
function wires(
  context: CanvasRenderingContext2D,
  {
    wide,
    high,
    time,
    yaw,
    tints,
    strength: all,
  }: { wide: number; high: number; time: number; yaw: number; tints: string[]; strength: number },
) {
  context.lineWidth = 1
  for (let i = 0; i < 4; i++) {
    const left = high * (0.1 + i * 0.085)
    const right = high * (0.2 + i * 0.06)
    const sag = high * (0.3 + 0.05 * i + 0.012 * Math.sin(time * 0.6 + i))
    const aside = yaw * high * 0.12
    const tint = tints[i % 2 ? 1 : 0]
    const at = ((time * (0.05 + 0.02 * i) + i * 0.3) % 1.4) - 0.2
    const color = context.createLinearGradient(0, 0, wide, 0)
    color.addColorStop(0, `${tint}00`)
    for (const [where, strength] of [
      [Math.max(0.08, Math.min(0.9, at - 0.06)), '30'],
      [Math.max(0.09, Math.min(0.91, at)), at > 0.09 && at < 0.91 ? 'c0' : '30'],
      [Math.max(0.1, Math.min(0.92, at + 0.06)), '30'],
    ] as const)
      color.addColorStop(where, tint + strength)
    color.addColorStop(1, `${tint}00`)
    context.globalAlpha = Math.min(1, all)
    context.strokeStyle = color
    context.beginPath()
    context.moveTo(0, left)
    context.quadraticCurveTo(wide * 0.45 + aside, (left + right) / 2 + sag, wide, right)
    context.stroke()
  }
}

const restOf = (kind: Kind) => ({ yaw: heads[kind].yaw, pitch: heads[kind].pitch })

/** How it would hold its head, if it were there already. */
function aimOf(kind: Kind, doing: Doing, time: number, mouth: Mouth) {
  const { yaw, pitch } = restOf(kind)
  const side = Math.sign(yaw)
  const drift = (speed: number, by: number) =>
    (Math.sin(time * speed) + Math.sin(time * speed * 0.37 + 2)) * 0.5 * by
  const aim = {
    yaw: yaw + drift(0.5, 0.16),
    pitch: pitch + drift(0.7, 0.05),
    roll: drift(0.4, 0.04),
    lookX: -yaw * 1.5 + drift(0.9, 0.3),
    lookY: 0,
  }
  // It turns to whoever is talking, and tilts its head.
  if (doing === 'listening')
    return { ...aim, yaw: yaw * 0.45 + drift(0.4, 0.05), roll: aim.roll + 0.1 }
  if (doing === 'thinking')
    return {
      ...aim,
      yaw: yaw + side * 0.12 + drift(0.5, 0.08),
      pitch: pitch - 0.1,
      lookX: side * 0.8,
      lookY: 0.9,
    }
  if (doing === 'speaking') return { ...aim, pitch: aim.pitch + mouth.open * 0.07 }
  return aim
}

interface Measures {
  cellW: number
  cellH: number
  glitch: number
  time: number
  ink: string | CanvasGradient
  /** For light: how little is seen through it. */
  solid?: number
}

function paint(
  context: CanvasRenderingContext2D,
  { ink, accent, slip, strays }: Frame,
  { cellW, cellH, glitch, time, ink: color, solid }: Measures,
  [light, ghost1, ghost2]: string[],
) {
  const line = (text: string, row: number, by = 0) => {
    if (text.trim()) context.fillText(text, (slip[row] + by) * cellW, (row + 0.5) * cellH)
  }
  if (glitch) {
    // Two faint copies to either side, wider apart where it has slipped.
    const apart = (0.7 + 0.3 * Math.sin(time * 1.3)) * glitch
    for (const [colour, side] of [
      [ghost1, -1],
      [ghost2, 1],
    ] as const) {
      context.fillStyle = colour
      context.globalAlpha = 0.45
      for (let l = LAYERS - 2; l < LAYERS; l++)
        ink[l].forEach((text, row) => line(text, row, side * (apart + Math.abs(slip[row]) * 0.3)))
    }
  }
  context.fillStyle = color
  for (let l = 0; l < LAYERS; l++)
    ink[l].forEach((text, row) => {
      // Light can be seen through, and more so in some places, which move.
      const clear = solid
        ? solid + (1 - solid) * 0.9 * Math.sin(row * 0.21 - (glitch ? time * 0.8 : 0))
        : 1
      context.globalAlpha = (solid ? SHEER : STRENGTH)[l] * clear
      line(text, row)
    })
  context.fillStyle = light
  context.globalAlpha = 1
  accent.forEach((text, row) => line(text, row))
  // One at a time: runes come from another font, where they aren't all as wide.
  context.textAlign = 'center'
  for (const { row, column, rune, strength } of strays) {
    context.globalAlpha = strength
    context.fillText(rune, (column + 0.5 + slip[row]) * cellW, (row + 0.5) * cellH)
  }
  context.textAlign = 'start'
  context.globalAlpha = 1
}

const ADVANCES = new WeakMap<CanvasRenderingContext2D, number>()
/** The size of the font in which a character is this wide. */
function measured(context: CanvasRenderingContext2D, width: number): number {
  let advance = ADVANCES.get(context)
  if (!advance) {
    context.font = `100px ${FONT}`
    advance = context.measureText('@'.repeat(20)).width / 2000
    ADVANCES.set(context, advance)
  }
  return width / advance
}

const LIGHT = new Map<string, boolean>()
/** Whether a colour is nearer white than black, however CSS has written it. */
function isLight(color: string): boolean {
  let known = LIGHT.get(color)
  if (known === undefined) {
    const one = new OffscreenCanvas(1, 1).getContext('2d')!
    one.fillStyle = color
    one.fillRect(0, 0, 1, 1)
    const [r, g, b] = one.getImageData(0, 0, 1, 1).data
    known = r * 0.3 + g * 0.59 + b * 0.11 > 127
    LIGHT.set(color, known)
  }
  return known
}
