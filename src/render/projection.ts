import type { Vec3 } from '../orbit'
export type View = 'oblique' | 'north' | 'side' | 'free'
export type Point = [number, number]
// Keep one AU-to-screen factor across each full perihelion–aphelion
// interval. Only compress the gaps. Neptune and Pluto share a scale.
const bands = [
  [0, 0.48, 0.315],
  [0.7, 0.75, 0.254],
  [0.96, 1.04, 0.235],
  [1.35, 1.7, 0.191],
  [4.89, 5.51, 0.0735],
  [8.9, 10.2, 0.0467],
  [18, 20.4, 0.0267],
  [29, Infinity, 0.0188],
]
export function compressedRadius(d: number) {
  let last = 0,
    prev = 0
  for (const [lo, hi, k] of bands) {
    if (d < lo) return prev + ((d - last) * (lo * k - prev)) / (lo - last)
    if (d <= hi) return d * k
    last = hi
    prev = hi * k
  }
  return d
}
// +Z is ecliptic north. Canvas Y grows downwards, hence the sign
// inversion. From the north pole, +X is right and +Y is up.
export function camera(angle: number, tilt: number, roll: number) {
  const a = Math.cos(angle),
    b = Math.sin(angle),
    c = Math.cos(roll),
    s = Math.sin(roll)
  const h = Math.sqrt(Math.max(0, 1 - tilt * tilt))
  return ([x, y, z]: Vec3): Vec3 => {
    const p = x * a - y * b,
      q = x * b + y * a,
      r = -q * tilt - z * h
    return [p * c - r * s, p * s + r * c, -q * h + z * tilt]
  }
}
