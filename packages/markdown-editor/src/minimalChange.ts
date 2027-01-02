/** The smallest change that turns `current` into `text`, so that the cursor and what's drawn stay put. */
export function minimalChange(
  current: string,
  text: string,
): { from: number; to: number; insert: string } {
  const shorter = Math.min(current.length, text.length)
  let start = 0
  while (start < shorter && current[start] === text[start]) start += 1
  let end = 0
  while (end < shorter - start && current[current.length - 1 - end] === text[text.length - 1 - end])
    end += 1
  return { from: start, to: current.length - end, insert: text.slice(start, text.length - end) }
}
