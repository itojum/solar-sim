import { SphereGeometry } from 'three'

// Approximate minor/major and intermediate/major axis ratios, then relief.
// The mesh uses radial displacements continuous across the UV seam.
export const shape: Record<string, [number, number, number]> = {
  vesta: [0.78, 0.96, 0.036],
  psyche: [0.62, 0.81, 0.062],
  eros: [0.32, 0.34, 0.112],
  phobos: [0.68, 0.81, 0.067],
  deimos: [0.63, 0.81, 0.051],
  amalthea: [0.49, 0.57, 0.078],
  himalia: [0.67, 0.81, 0.062],
  hyperion: [0.57, 0.75, 0.098],
  proteus: [0.92, 0.97, 0.06],
  mimas: [0.92, 0.95, 0.012],
  miranda: [0.97, 0.99, 0.022],
}
export function bodyGeometry(id: string, mini = false) {
  const form = shape[id]
  const g = new SphereGeometry(1, mini ? 28 : 96, mini ? 17 : 64)
  if (!form) return g
  const [height, depth, relief] = form
  const pos = g.getAttribute('position')
  let maxRadius = 0
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const terrain =
      Math.sin(x * 5 - y * 2) * Math.sin(z * 5 + y * 4) +
      0.47 * Math.sin(z * 10 + y * 7) +
      0.26 * Math.sin(y * 18 + x * 13) * Math.cos(z * 14)
    const impact =
      id === 'phobos' || id === 'mimas'
        ? Math.max(
            0,
            1 - ((x + 0.58) ** 2 + (y - 0.1) ** 2 + (z - 0.81) ** 2) / 0.108,
          )
        : 0
    const radius = 1 + terrain * relief - 0.109 * impact
    pos.setXYZ(i, x * radius, y * radius * height, z * radius * depth)
    maxRadius = Math.max(
      maxRadius,
      Math.hypot(x, y * height, z * depth) * radius,
    )
  }
  g.scale(1 / maxRadius, 1 / maxRadius, 1 / maxRadius)
  g.computeVertexNormals()
  return g
}
