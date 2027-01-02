export const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export const numbers = (from: ArrayLike<number>, by: number) =>
  Float32Array.from(from, (n) => n / by)
