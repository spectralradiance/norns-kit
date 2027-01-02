# @norn-apps/talking-face

A face drawn in characters, which breaks up a little as it talks: an angel made of light, a human, a
wolf, a serpent or a robot, each in a place of its own. Its mouth follows a voice by the sound alone, so any voice and any language will do. Nothing is recorded, and it its one
dependency is three.js, which is fetched only when a solid head is first shown.

```tsx
import { createVoice } from '@norn-apps/talking-face'
import { Face } from '@norn-apps/talking-face/react'

const voice = createVoice()
const speaker = kokoroEngine({ …, createAudioContext: () => voice.hear(new AudioContext()) })

<Face kind="wolf" mouth={voice.mouth} jolt={voice.jolt} doing="speaking" className="h-80 w-full" />
```

Without React, in any page:

```ts
const face = showFace(canvas, { kind: 'robot', mouth: voice.mouth })
face.set({ doing: 'thinking' })
face.remove()
```

| Option   | For                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------- |
| `kind`   | `angel`, `human`, `wolf`, `serpent` or `robot`                                                      |
| `mouth`  | Gives the mouth to show now. `voice.mouth`, or your own: `{ open, wide, teeth }`                    |
| `doing`  | `resting`, `listening` (turns to you), `thinking` (looks away, and runes run down it) or `speaking` |
| `glitch` | 0 for none, to 1. By default 0.5                                                                    |
| `scene`  | Another canvas for what's around it to fill: see _Looks_                                            |
| `flat`   | `true` for the first heads, drawn from simple shapes, without three.js                              |
| `pixels` | `true` for pixel art, in place of characters. With either kind of head                              |
| `steady` | `true` keeps its distance and brings up no signs, for when it matters most to be clear              |
| `lines`  | How many lines of characters it's made of. By default 76                                            |

## The heads

They're solid, each with its own bones, hair and eyes, drawn by the graphics card and then turned into
characters. People share one mesh, so any of them can become another. When something is said with force it
leans in, and now and then, while it listens or thinks, one of its eyes is looked at from near by. Where
there's no graphics card, the flat heads are drawn instead.

In pixel art (`src/pixels.ts`) the same points become squares: a few shades of each persona's own colours,
with a pattern of dots between them and a dark line around it. What's around it is in squares too.

Signs come up among the characters as well, mostly with what's said with force: runes for Hel, Fenrir and
Jörmungandr, and other figures for the rest (`src/signs.ts`).

`scripts/shapes.mjs` makes the shapes of the people from [MakeHuman](https://github.com/makehumancommunity/makehuman)'s
base mesh, and Fenrir from [3d wolf](https://opengameart.org/content/3d-wolf) by NewDLC. Both are CC0. `scripts/drawn.mjs` makes the faces of Rei,
Motoko and Lain from [early samples of VRoid Studio](https://opengameart.org/content/vroid-studio-cc0-models) by the
VRoid Project, which are CC0 too. Their hair is made in `src/shapes/drawn.ts`. The
serpent, the robot, the crown and all the hair are made in `src/shapes`.

## Hearing the voice

`voice.hear(context)` hears all that's played in an `AudioContext`, and `voice.listen(node)` one sound in it,
such as an `<audio>` element's. It allows for speakers that are late, as wireless ones are. The voices built
into the browser (`speechSynthesis`) can't be heard by a page, so for those the mouth stays shut.

Openness comes from how loud the sound is and where its first resonance is, round or spread lips from the
second, and teeth from hiss. It's a likeness and not lip-reading: "b" and "k" look much the same.

## Disturbing the voice

`voice.disturb(0.5)` lets the pitch of what's played through `hear` wander, by about 3% at 0.5 and 6% at 1,
and has it skip now and then, saying a moment of sound again. No word is lost: it catches up in the next
pause. Give the face `jolt={voice.jolt}` and it breaks up at the same moment. At 0, as it is at first, the
voice is left alone.

For a second or two at a time it also turns the voice into a machine's, and the robot always sounds like
that (`src/monotone.ts`). The same words are said on one electronic note, as loud and as clear as before. It
runs in an audio worklet, so a strict page has to allow scripts from itself.

## More than one voice

`voice.sound(sounds.hel)` makes what's played through `hear` sound like someone else, and there's one in
`sounds` for each face and look: deeper or higher, doubled, metallic, as from an old radio, with a whisper
saying the same words, or in a great hall. `PLAIN` is the voice as it was. Ask the engine to speak at
`speed / sound.pitch`, since a deeper voice is also slower.

## Looks

It takes the size CSS gives the canvas, and is light on dark or dark on light as its `color` is. Each has
colours of its own. `--face-glow-1` to `--face-glow-4` change those of the head, from the top down, and
`--face-ghost-1` and `--face-ghost-2` the edges that show beside it.

All of it is made in layers: where it is, behind it; large, faint symbols; an echo of itself; the face, which
can be seen through; and what's in front. What's around each comes from who it is (`src/world.ts`):

| Who       | Around it                                                                                 |
| --------- | ----------------------------------------------------------------------------------------- |
| `angel`   | Three rows of feathers to each side, a halo, and wheels that turn within each other       |
| `code`    | Light: a sun's rays, rings where it's split into colours, and lines that glow on its skin |
| `shell`   | Shadow: an eclipse over a city, hard light from one side, and a shadow that follows late  |
| `signal`  | A faint sound: its own voice as rings and as a line, and outlines of itself, fading       |
| `hel`     | A hall, with a tree in leaf on her living side and a bare one on the other, mist and snow |
| `wolf`    | Fenrir: a moon, northern lights, pines, his breath, and the chain that once held him      |
| `serpent` | Jörmungandr: his own coil around the world, with its tail in its mouth, the sea and rain  |
| `robot`   | Gears that drive each other, and circuits with something passing along them               |
| `human`   | A fingerprint as large as a room, with a heartbeat through it, leaves, and many alphabets |

To have that fill a page or a window and not only its own canvas, give `scene`: another canvas, behind the
face and as large as you like. It's drawn around wherever the face is. It's best faint behind words.

The angel passes slowly between three looks, `code`, `shell` and `signal`, with wings in all of them, about
half a minute for each. To have one of those as itself, give `look`, and when that changes it becomes the
other over some seconds. `hel`, who is half alive, comes only when she's chosen.

It never flashes. For people who've asked their computer for less motion, only the mouth and eyes move,
and there are no signs.
Screen readers pass over it, so say what it's doing in words as well.
