# @norn-apps/talking-face

A face drawn in characters, which breaks up a little as it talks: an angel made of light, a human, a
wolf or a robot. Its mouth
follows a voice by the sound alone, so any voice and any language will do. Nothing is recorded, and it has
no dependencies.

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
| `kind`   | `angel`, `human`, `wolf` or `robot`                                                                 |
| `mouth`  | Gives the mouth to show now. `voice.mouth`, or your own: `{ open, wide, teeth }`                    |
| `doing`  | `resting`, `listening` (turns to you), `thinking` (looks away, and runes run down it) or `speaking` |
| `glitch` | 0 for none, to 1. By default 0.5                                                                    |
| `lines`  | How many lines of characters it's made of. By default 46, or 58 for the angel                       |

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

## More than one voice

`voice.sound(sounds.hel)` makes what's played through `hear` sound like someone else, and there's one in
`sounds` for each face and look: deeper or higher, doubled, metallic, as from an old radio, with a whisper
saying the same words, or in a great hall. `PLAIN` is the voice as it was. Ask the engine to speak at
`speed / sound.pitch`, since a deeper voice is also slower.

## Looks

It takes the size CSS gives the canvas and is drawn in its `color`, light on dark or dark on light.
`--face-accent` is for its eyes, and `--face-ghost-1` and `--face-ghost-2` for the edges that show beside it. The angel
has colours of its own, `--face-glow-1` to `--face-glow-4` from its hair down.

The angel is made in layers: wires and large, faint symbols behind it, an echo of itself, the face, which
can be seen through, and small bright symbols in front, some of them going round its head. Light runs down
it in streams.

It passes slowly between three looks, `code`, `shell` and `signal`, each with its own face, hair, colours,
symbols and ways of moving, about half a minute for each. To choose, give `look`, and when that changes it
becomes the other over some seconds. `hel`, who is half alive, comes only when she's chosen.

It never flashes. For people who've asked their computer for less motion, only the mouth and eyes move.
Screen readers pass over it, so say what it's doing in words as well.
