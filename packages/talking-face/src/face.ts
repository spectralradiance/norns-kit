import { disturb, type Frame, LAYERS } from './glitch.ts'
import { floating, SIZES, type Floating } from './depth.ts'
import { heads, type Kind, Part, type Pose } from './heads.ts'
import {
  type Color,
  type Look,
  lookAt,
  type LookName,
  looks,
  others,
  own,
  passing,
} from './looks.ts'
import { look, picture, type Picture } from './light.ts'
import { CLOSED, type Mouth, toward } from './mouth.ts'
import { blocks, enlarge, rgbOf, specks, SQUARES, squares } from './pixels.ts'
import type { createEarly } from './early.ts'
import { createSigns, how, inked, METALS, type Shown } from './signs.ts'
import type { Solids } from './solid.ts'
import { layer, type Layer, SPAN, linesOf, REMEMBERS, STEPS, surroundings } from './world.ts'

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
  /** How many lines of characters it's made of. By default 64. */
  lines?: number
  /** For the angel: one of its looks. When this changes, it becomes the other over some seconds. By
   * default it passes slowly between them all. */
  look?: LookName
  /** It keeps its distance, and no signs come up: for when it matters most to be clear. */
  steady?: boolean
  /** Drawn from simple shapes, as it was at first, and not as a solid. It's that way too where
   * there's no graphics card to draw solids with. */
  flat?: boolean
  /** The angel and Hel as they were when they first were solid. The rest stay as they are. */
  early?: boolean
  /** In pixel art: coloured squares, and not characters. */
  pixels?: boolean
  /** For what's around it to fill more than its own canvas: one behind it, as large as that may be.
   * It stays where the face is, and is drawn as far as this goes. */
  scene?: HTMLCanvasElement | null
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
/** Seconds in which it becomes another, and someone with another head. */
const BECOMES = 7
const TURNS = 1.5
const LINES = 76
/** As many as the first heads were made for. */
const FIRST_LINES = 64
const GHOSTS = [rgbOf([338, 85, 62]), rgbOf([197, 90, 60])]
/** Seconds between two pictures of what's around it, which moves slowly, and when there's much of it. */
const SLOWLY = 1 / 13
const MORE_SLOWLY = 1 / 8
const MUCH = 20_000
/** About how many characters there are at most. Everything gets larger together in a larger place. */
const MANY = 46_000
/** Seconds for which an eye is looked into. */
const NEARS = 7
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
  let wanted = ''
  let becoming = { from: looks.code, since: -99, takes: BECOMES }
  let head: Kind | undefined
  /** What it said and how it was, lately, the last first. */
  let lately: { at: number; open: number; part: Uint8Array }[] = []
  let around:
    | {
        behind: Layer
        front: Layer
        at: number
        drawn: [string[][][], string[][][]]
        small?: [OffscreenCanvas, OffscreenCanvas]
        place: Place
        scene?: HTMLCanvasElement
      }
    | undefined
  /** Solid heads come when they're first asked for. Until then there's nothing. */
  let solids: Solids | 'coming' | 'none' | undefined
  let firsts: ReturnType<typeof createEarly> | 'coming' | 'none' | undefined
  /** Those who were drawn first have only solid heads. */
  const isFlat = () => !!now.flat && !(now.look && own[now.look])
  const isEarly = () =>
    !now.flat && !!now.early && now.kind === 'angel' && (!now.look || now.look === 'hel')
  let removed = false
  const signs = createSigns()
  let small: OffscreenCanvas | undefined
  let signed: readonly Shown[] = []
  /** How open its mouth is lately, and how much more than that it is now. */
  let usual = 0
  let force = 0
  /** Looking into its eye: how near, and when next. */
  let near = 0
  let nears = 12 + Math.random() * 20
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
    if (since < (calm ? 1 / 12 : 1 / 20) - 0.004) return
    last = at
    const time = (at - began) / 1000
    const seconds = Math.min(since, 0.2)
    mouth = toward(mouth, now.mouth?.() ?? CLOSED, seconds)
    if (time > blink + 0.16) blink = time + 2 + Math.random() * 4.5
    const aim = aimOf(now.kind, now.doing ?? 'resting', still.matches ? 0 : time, mouth)
    // Turned so that both her halves are seen.
    if (!now.flat && !isEarly()) aim.yaw += 0.24 * (pose.look?.dead ?? 0)
    const ease = 1 - Math.exp(-seconds / 0.35)
    for (const key of ['yaw', 'pitch', 'roll', 'lookX', 'lookY'] as const)
      pose[key] += (aim[key] - pose[key]) * ease
    const clock = (at - shownAt) / 1000
    const who = now.kind + (now.look ?? '')
    if (who !== wanted) {
      // The first is there at once.
      becoming = {
        from: pose.look ?? looks.code,
        since: pose.look ? clock : -99,
        takes: head === now.kind ? BECOMES : TURNS,
      }
      head = now.kind
      wanted = who
    }
    const cycles = now.kind === 'angel' && !now.look
    let its = now.kind !== 'angel' ? others[now.kind] : now.look ? looks[now.look] : lookAt(clock)
    const by = still.matches ? 1 : (clock - becoming.since) / becoming.takes
    // Passing from each to the next, it wanders already.
    if (by < 1 || !(cycles || still.matches)) its = passing(becoming.from, its, by, clock)
    if (!still.matches) flow += seconds * its.speed
    pose = { ...pose, look: its, ...mouth, eyes: time > blink ? 0.05 : 1 }
    const calmly = still.matches || !!now.steady
    usual += (mouth.open - usual) * (1 - Math.exp(-seconds / 1.6))
    const strong = calmly ? 0 : Math.min(1, Math.max(0, (mouth.open - usual - 0.16) * 2.4))
    force += (strong - force) * (1 - Math.exp(-seconds / (strong > force ? 0.16 : 0.7)))
    // While it listens or thinks, now and then, slowly, and never while it speaks.
    const intent = now.doing === 'listening' || now.doing === 'thinking'
    if (time > nears + NEARS || (!intent && time > nears)) nears = time + 25 + Math.random() * 35
    const into = intent && !calmly && time > nears ? 1 : 0
    near += (into - near) * (1 - Math.exp(-seconds / (now.doing === 'speaking' ? 0.5 : 1.7)))
    pose = { ...pose, force, near: near < 0.004 ? 0 : near }
    const glitch = still.matches ? 0 : (now.glitch ?? 0.5)
    const name = now.kind === 'angel' ? (now.look ?? 'angel') : now.kind
    signed = signs.at(
      time,
      name,
      force,
      calmly ? 0 : now.doing === 'speaking' ? glitch * 1.6 : glitch,
    )
    draw(glitch, time)
  }

  /** Draws the head, if it's there yet. */
  const see = (into: Picture, time: number) => {
    if (isFlat() || solids === 'none') {
      look(into, heads[now.kind], pose, now.pixels ? 1 : TALL)
      return true
    }
    if (isEarly() && firsts !== 'none') {
      if (!firsts) {
        firsts = 'coming'
        void import('./early.ts').then(
          (made) => {
            if (removed) return
            try {
              firsts = made.createEarly()
            } catch {
              firsts = 'none'
            }
          },
          () => (firsts = 'none'),
        )
      }
      if (firsts === 'coming') return false
      const who = (pose.look?.dead ?? 0) > 0.5 ? 'hel' : 'angel'
      if (firsts.look(into, who, pose, now.pixels ? 1 : TALL)) return true
      firsts = 'none'
    }
    if (!solids) {
      solids = 'coming'
      void import('./solid.ts').then(
        ({ createSolids }) => {
          if (removed) return
          try {
            solids = createSolids()
          } catch {
            solids = 'none'
          }
        },
        () => (solids = 'none'),
      )
    }
    if (solids === 'coming') return false
    if ((solids as Solids).look(into, now.kind, pose, now.pixels ? 1 : TALL, time, now.look))
      return true
    solids = 'none'
    return false
  }

  const draw = (glitch: number, time: number) => {
    const scale = devicePixelRatio || 1
    const [wide, high] = [canvas.clientWidth, canvas.clientHeight]
    if (!wide || !high) return
    const [w, h] = [Math.round(wide * scale), Math.round(high * scale)]
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
    const pixels = !!now.pixels
    const tall = pixels ? 1 : TALL
    const scene = now.scene ?? undefined
    const [face, place] = [scene && canvas.getBoundingClientRect(), scene?.getBoundingClientRect()]
    const filled = face && place && place.width && place.height ? place : undefined
    // What's around it is made of the same characters, so there may have to be fewer.
    const least = filled ? Math.sqrt((filled.width * filled.height * tall) / MANY) : 0
    const rows = Math.max(
      12,
      Math.min(
        Math.floor(high / Math.max(1, least)),
        now.lines ?? (pixels ? SQUARES : isFlat() || isEarly() ? FIRST_LINES : LINES),
      ),
    )
    const cellH = high / rows
    const size = measured(context, cellH / tall)
    const cellW = cellH / tall
    const columns = Math.floor(wide / cellW)
    if (!view || view.columns !== columns || view.rows !== rows) view = picture(columns, rows)
    if (!see(view, time)) return

    const style = getComputedStyle(canvas)
    const ink = style.color
    const lightInk = isLight(ink)
    const its = pose.look!
    const made = disturb(view, {
      time,
      glitch,
      lightInk,
      thinking: now.doing === 'thinking',
      jolt: now.jolt?.(),
      flow,
      streams: its.streams,
      sway: its.sway,
    })
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, wide, high)
    context.translate((wide - columns * cellW) / 2, 0)
    context.font = `${size}px ${FONT}`
    context.textBaseline = 'middle'
    const of = (name: string, other: string) => style.getPropertyValue(name).trim() || other
    const body = context.createLinearGradient(0, high * 0.1, 0, high * 0.95)
    its.colors.forEach(([hue, saturation, lightness], i) => {
      const wander = still.matches ? 0 : Math.sin(time * 0.21 + i * 1.3) * 12
      const color = colorOf([hue + wander, saturation, lightness], lightInk)
      body.addColorStop(i / (its.colors.length - 1), of(`--face-glow-${i + 1}`, color))
    })
    const tints = its.tints.map((tint) => colorOf(tint, lightInk))
    const metals = METALS.map((metal) => colorOf(metal, lightInk))
    const when = still.matches ? 0 : time
    const [ghost1, ghost2] = [of('--face-ghost-1', '#ff4d8d'), of('--face-ghost-2', '#35c9ff')]
    const known = now.kind === 'angel' && now.look ? own[now.look] : undefined
    if (pixels) {
      small =
        small?.width === columns && small.height === rows
          ? small
          : new OffscreenCanvas(columns, rows)
      const on = small.getContext('2d')!
      const seen = squares(view, made, {
        look: its,
        known,
        flow,
        thinking: now.doing === 'thinking',
        time: when,
        person: now.kind === 'angel' || now.kind === 'human',
        ghosts: glitch ? [GHOSTS[0], GHOSTS[1]] : [],
      })
      on.putImageData(new ImageData(seen, columns, rows), 0, 0)
      for (const { row, column, strength } of made.strays) {
        on.fillStyle = metals[(row + column) % 3]
        on.globalAlpha = strength
        on.fillRect(column, row, 1, 1)
      }
      on.globalAlpha = 1
      enlarge(context, small, columns * cellW, rows * cellH)
    } else {
      paint(
        context,
        made,
        { cellW, cellH, glitch, time, ink: body, solid: its.solid },
        [colorOf(its.light, lightInk), tints[0], ghost1, ghost2],
        metals,
      )
      const cells = { cellW, cellH, lightInk }
      if (its.dead > 0.05 && !now.flat && !isEarly())
        tinge(context, view, made.slip, cells, SKIN, COLD, 0.6 * Math.min(1, its.dead))
      if (known) {
        const { hair, skin } = known
        const low: Color = [hair[0] - 6, hair[1], hair[2] - 8]
        tinge(context, view, made.slip, cells, [Part.hair], [hair, low], 0.8)
        tinge(context, view, made.slip, cells, SKIN, [skin, its.colors[3]], 0.7)
      }
      shine(context, { w, h, high, time, cellH, lightInk, glitch })
    }
    surround(context, {
      w,
      h,
      scale,
      wide,
      high,
      size,
      time: when,
      yaw: pose.yaw,
      lightInk,
      its,
      cell: pixels ? cellH : 0,
    })

    // Where it is. Drawn last, but behind all that's there already.
    const aside = (wide - columns * cellW) / 2
    // In the face's own canvas: where it begins, how large it is, and how large a character.
    let at = { left: aside, top: 0, cellW, cellH, columns, rows }
    if (face && filled) {
      // On the same grid, which begins outside of the place.
      const [left, top] = [filled.left - face.left, filled.top - face.top]
      const [before, above] = [Math.ceil((aside - left) / cellW), Math.ceil(-top / cellH)]
      at = {
        ...at,
        left: aside - before * cellW,
        top: -above * cellH,
        columns: Math.ceil((left + filled.width - aside) / cellW) + before,
        rows: Math.ceil((top + filled.height) / cellH) + above,
      }
    }
    const same =
      around &&
      !!around.small === pixels &&
      Object.entries(at).every(([k, v]) => around!.place[k as keyof Place] === v)
    if (!same || !around || around.scene !== scene) {
      if (around?.scene && around.scene !== scene) wipe(around.scene)
      const unit = SPAN / ((Math.min(rows * tall, columns) / 2) * cellW)
      const where = {
        x: (at.left + at.cellW / 2 - wide / 2) * unit,
        y: (high / 2 - at.top - at.cellH / 2) * unit,
        across: at.cellW * unit,
        down: at.cellH * unit,
      }
      around = {
        behind: layer(at.columns, at.rows, tall, where),
        front: layer(at.columns, at.rows, tall, where),
        at: -99,
        drawn: [[], []],
        place: at,
        scene,
      }
      // Of another size now.
      lately = lately.map(({ at: when, open }) => ({ at: when, open, part: new Uint8Array() }))
    }
    const fresh = Math.abs(time - around.at) > (at.columns * at.rows > MUCH ? MORE_SLOWLY : SLOWLY)
    if (fresh) {
      const ago = (seconds: number) => lately.find((one) => one.at <= time - seconds)
      lately = lately.filter((one) => one.at > time - REMEMBERS)
      const part = scene ? seenFrom(view, at, { cellW, cellH, aside }) : view.part.slice()
      lately.unshift({ at: time, open: pose.open, part })
      const { behind, front } = around
      surroundings(
        behind,
        front,
        its.scenery,
        {
          time: when,
          yaw: pose.yaw,
          said: (seconds) => (still.matches ? 0 : (ago(seconds)?.open ?? 0)),
          seen: (seconds) => ago(seconds)?.part,
          thinking: now.doing === 'thinking',
        },
        { columns: at.columns, part },
      )
      const drawn: [string[][][], string[][][]] = [linesOf(behind), linesOf(front)]
      const inBlocks = (one: string[][][]) => blocks(one, at.columns, at.rows, tints)
      around = {
        ...around,
        at: time,
        drawn,
        small: pixels ? [inBlocks(drawn[0]), inBlocks(drawn[1])] : undefined,
      }
    }
    const [behind, front] = around.drawn
    const letters = `${measured(context, at.cellW)}px ${FONT}`
    const inSquares = around.small
    const write = (on: CanvasRenderingContext2D, all: string[][][]) => {
      if (inSquares) {
        const one = inSquares[all === behind ? 0 : 1]
        enlarge(on, one, at.columns * at.cellW, at.rows * at.cellH)
        return
      }
      on.textAlign = 'start'
      on.textBaseline = 'middle'
      on.font = letters
      for (const [tint, steps] of all.entries()) {
        on.fillStyle = tints[tint]
        for (const [step, rowsOf] of steps.entries()) {
          on.globalAlpha = (step + 0.7) / (STEPS + 0.2)
          for (const [row, text] of rowsOf.entries())
            if (text) on.fillText(text, 0, (row + 0.5) * at.cellH)
        }
      }
      on.globalAlpha = 1
    }
    context.save()
    context.translate(at.left, at.top)
    if (!scene) {
      context.globalCompositeOperation = 'destination-over'
      write(context, behind)
      context.globalCompositeOperation = 'source-over'
    }
    write(context, front)
    context.restore()
    drawSigns(context, signed, {
      time,
      wide,
      high,
      cellW,
      cellH,
      yaw: pose.yaw,
      near,
      metals,
      lightInk,
      pixels,
    })
    if (!fresh || !scene || !place || !face) return
    const [sw, sh] = [Math.round(place.width * scale), Math.round(place.height * scale)]
    if (scene.width !== sw || scene.height !== sh) [scene.width, scene.height] = [sw, sh]
    const far = scene.getContext('2d')!
    far.save()
    far.setTransform(scale, 0, 0, scale, 0, 0)
    far.clearRect(0, 0, place.width, place.height)
    const [left, top] = [at.left - place.left + face.left, at.top - place.top + face.top]
    far.translate(left, top)
    write(far, behind)
    // What's in front of the face is there already.
    far.beginPath()
    far.rect(-left, -top, place.width, place.height)
    far.rect(-at.left, -at.top, wide, high)
    far.clip('evenodd')
    write(far, front)
    far.restore()
  }

  frame = requestAnimationFrame(tick)
  return {
    set(changes) {
      now = { ...now, ...changes }
    },
    remove() {
      removed = true
      if (typeof solids === 'object') solids.remove()
      if (typeof firsts === 'object') firsts.remove()
      cancelAnimationFrame(frame)
      if (around?.scene) wipe(around.scene)
    },
  }
}

/** Cold, and never one colour: she isn't painted in two. */
const COLD: readonly Color[] = [
  [254, 46, 78],
  [228, 52, 74],
  [204, 46, 64],
  [262, 42, 56],
]
const SKIN = [Part.skin, Part.edge]

/** Another light on some of what it's made of, from the top down. */
function tinge(
  context: CanvasRenderingContext2D,
  { columns, rows, part }: Picture,
  slip: ArrayLike<number>,
  { cellW, cellH, lightInk }: { cellW: number; cellH: number; lightInk: boolean },
  on: readonly number[],
  colors: readonly Color[],
  much: number,
) {
  context.save()
  context.globalCompositeOperation = 'source-atop'
  context.globalAlpha = much
  const light = context.createLinearGradient(0, rows * cellH * 0.2, 0, rows * cellH)
  colors.forEach((color, i) =>
    light.addColorStop(i / Math.max(1, colors.length - 1), colorOf(color, lightInk)),
  )
  context.fillStyle = light
  const has = (i: number) => on.includes(part[i])
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const from = column
      while (column < columns && has(row * columns + column)) column++
      if (column > from)
        context.fillRect((from + slip[row]) * cellW, row * cellH, (column - from) * cellW, cellH)
    }
  context.restore()
}

/** Signs, in characters on the same grid, with a glow. */
function drawSigns(
  context: CanvasRenderingContext2D,
  signs: readonly Shown[],
  {
    time,
    wide,
    high,
    cellW,
    cellH,
    yaw,
    near,
    metals,
    lightInk,
    pixels,
  }: {
    time: number
    wide: number
    high: number
    cellW: number
    cellH: number
    yaw: number
    near: number
    metals: string[]
    lightInk: boolean
    pixels: boolean
  },
) {
  if (!signs.length || near > 0.3) return
  const unit = Math.min(high, wide) / 2 / SPAN
  context.save()
  context.font = `${measured(context, cellW)}px ${FONT}`
  context.textAlign = 'start'
  context.textBaseline = 'middle'
  for (const sign of signs) {
    const { strength, drawn } = how(sign, time)
    const turned = sign.on ? Math.sin(yaw) * 0.62 : Math.sin(yaw) * 0.1
    const size = sign.size * unit
    const room = wide / 2 - size * 1.35
    const [x, y] = [
      wide / 2 +
        // Whole, in a narrow picture too.
        Math.max(-room, Math.min(room, (sign.x * (sign.on ? Math.cos(yaw) : 1) + turned) * unit)),
      high / 2 - sign.y * unit,
    ]
    const thick = Math.max(0.09, (cellH * 0.34) / size)
    context.fillStyle = metals[sign.tint]
    context.shadowColor = context.fillStyle
    const marks: [x: number, y: number, ink: number][] = []
    const aside = (wide % cellW) / 2
    for (let row = Math.floor((y - size * 1.3) / cellH); row <= (y + size * 1.3) / cellH; row++)
      for (
        let column = Math.floor((x - size * 1.3) / cellW);
        column <= (x + size * 1.3) / cellW;
        column++
      ) {
        const [cx, cy] = [(column + 0.5) * cellW + aside, (row + 0.5) * cellH]
        const ink = inked(sign.strokes, drawn, (cx - x) / size, (y - cy) / size, thick)
        if (ink < 0.15) continue
        marks.push([column * cellW + aside, row * cellH, ink])
      }
    // What's under it gives way, all of it first, or each would take from the one before.
    context.shadowBlur = 0
    context.globalCompositeOperation = 'destination-out'
    context.globalAlpha = strength
    for (const [left, top] of marks) context.fillRect(left - cellW * 0.6, top, cellW * 2.2, cellH)
    context.globalCompositeOperation = 'source-over'
    context.shadowBlur = lightInk && !pixels ? cellH * 1.1 : 0
    for (const [left, top, ink] of marks) {
      if (pixels) {
        context.globalAlpha = strength
        if (ink > 0.4) context.fillRect(left, top, cellW, cellH)
        continue
      }
      // On a face, which is bright itself, it's lit from behind as well.
      if (sign.on && ink > 0.4) {
        context.globalAlpha = strength * ink * 0.62
        context.fillRect(left, top, cellW, cellH)
      }
      context.globalAlpha = strength * ink
      context.fillText(ink > 0.75 ? '#' : ink > 0.4 ? '+' : ':', left, top + cellH / 2)
    }
  }
  context.restore()
}

const wipe = (canvas: HTMLCanvasElement) =>
  canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height)

/** Where a grid of characters is in the face's canvas. */
interface Place {
  left: number
  top: number
  cellW: number
  cellH: number
  columns: number
  rows: number
}

/** The parts of the head as they are in a grid that's larger than its own, and coarser. */
function seenFrom(
  { part, columns, rows }: Picture,
  at: Place,
  { cellW, cellH, aside }: { cellW: number; cellH: number; aside: number },
) {
  const made = new Uint8Array(at.columns * at.rows)
  for (let row = 0; row < at.rows; row++) {
    const y = Math.floor((at.top + (row + 0.5) * at.cellH) / cellH)
    if (y < 0 || y >= rows) continue
    for (let column = 0; column < at.columns; column++) {
      const x = Math.floor((at.left + (column + 0.5) * at.cellW - aside) / cellW)
      if (x >= 0 && x < columns) made[row * at.columns + column] = part[y * columns + x]
    }
  }
  return made
}

/** Darker and greyer on a light page. */
const colorOf = ([hue, saturation, lightness]: readonly number[], lightInk: boolean) =>
  lightInk
    ? `hsl(${hue} ${saturation}% ${lightness}%)`
    : `hsl(${hue} ${saturation * 0.65}% ${lightness * 0.56}%)`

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
    cell,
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
    /** How large its squares are, in pixel art. */
    cell: number
  },
) {
  const all = floating(time, wide / high, yaw, its)
  const tints = [...its.tints, its.light, its.colors[1]].map((c) => colorOf(c, lightInk))
  const metals = METALS.map((metal) => colorOf(metal, lightInk))
  if (cell) {
    const grid = { wide, high, cell, aside: (wide % cell) / 2, tints, metals }
    context.save()
    context.globalCompositeOperation = 'destination-over'
    specks(
      context,
      all.filter(({ z }) => z < 0),
      grid,
    )
    context.globalCompositeOperation = 'source-over'
    specks(
      context,
      all.filter(({ z }) => z >= 0),
      grid,
    )
    context.restore()
    return
  }
  const put = (which: Floating[]) => {
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const step of SIZES) {
      context.font = `${size * step}px ${FONT}`
      for (const { symbol, x, y, size: sized, opacity, tint, rune } of which) {
        if (sized !== step || opacity < 0.02) continue
        context.globalAlpha = opacity
        context.fillStyle = rune ? metals[tint % 3] : tints[tint]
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

/** As `colorOf` writes them. */
const clear = (color: string, by: number) => color.replace(')', ` / ${by})`)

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
    color.addColorStop(0, clear(tint, 0))
    for (const [where, strength] of [
      [Math.max(0.08, Math.min(0.9, at - 0.06)), 0.19],
      [Math.max(0.09, Math.min(0.91, at)), at > 0.09 && at < 0.91 ? 0.75 : 0.19],
      [Math.max(0.1, Math.min(0.92, at + 0.06)), 0.19],
    ] as const)
      color.addColorStop(where, clear(tint, strength))
    color.addColorStop(1, clear(tint, 0))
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
  ink: CanvasGradient
  /** How little is seen through it. */
  solid: number
}

function paint(
  context: CanvasRenderingContext2D,
  { ink, accent, marks, slip, strays }: Frame,
  { cellW, cellH, glitch, time, ink: color, solid }: Measures,
  [light, marked, ghost1, ghost2]: string[],
  metals: readonly string[],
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
      const clear = solid + (1 - solid) * 0.9 * Math.sin(row * 0.21 - (glitch ? time * 0.8 : 0))
      context.globalAlpha = SHEER[l] * clear
      line(text, row)
    })
  context.globalAlpha = 1
  context.fillStyle = marked
  marks.forEach((text, row) => line(text, row))
  context.fillStyle = light
  accent.forEach((text, row) => line(text, row))
  // One at a time: runes come from another font, where they aren't all as wide.
  context.textAlign = 'center'
  for (const { row, column, rune, strength } of strays) {
    context.globalAlpha = strength
    // By column, so that what runs down stays as it is.
    context.fillStyle = metals[column % 3]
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
