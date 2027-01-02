import { type CSSProperties, useEffect, useRef } from 'react'
import { type FaceOptions, type ShownFace, showFace } from './face.ts'

export interface FaceProps extends FaceOptions {
  className?: string
  style?: CSSProperties
}

/**
 * A face that follows a voice. It fills the size it's given in CSS. Screen readers pass over it, so
 * what it's doing has to be said in words as well.
 */
export function Face({ className, style, ...options }: FaceProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const shown = useRef<ShownFace>(undefined)
  const { kind, mouth, doing, glitch, lines, look, jolt, scene, flat, early, steady, pixels } =
    options
  useEffect(() => {
    shown.current = showFace(canvas.current!, { kind: 'human' })
    return () => shown.current?.remove()
  }, [])
  useEffect(
    () =>
      shown.current?.set({
        kind,
        mouth,
        doing,
        glitch,
        lines,
        look,
        jolt,
        scene,
        flat,
        early,
        steady,
        pixels,
      }),
    [kind, mouth, doing, glitch, lines, look, jolt, scene, flat, early, steady, pixels],
  )
  return <canvas ref={canvas} aria-hidden className={className} style={style} />
}
