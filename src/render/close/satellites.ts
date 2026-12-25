import * as T from 'three'
import { childrenOf, moons } from '../../data/moons'
import { position, orbitPath, type Vec3 } from '../../orbit'
import { observerLongitude, orientation } from './axis'
import { moonMap } from './terrain'
import { bodyGeometry, shape } from './shape'

export function primaryRadius(id: string) {
  if (id === 'mars' || id === 'pluto') return 2.01
  if (id === 'saturn') return 0.96
  return childrenOf(id).length ? 1.63 : 2.24
}

// Reserve a non-intersecting radial band for each orbit. Divide remaining
// space by log-distance. A close view prioritizes visibility over scale.
type OrbitBand = {
  size: number
  mid: number
  weight: number
  c: number
  s: number
}
const bands = new Map<string, OrbitBand>()
export function band(id: string) {
  const known = bands.get(id)
  if (known) return known
  const parent = moons[id].parent
  const ids = childrenOf(parent).sort((a, b) => moons[a].a - moons[b].a)
  const angle = (observerLongitude(parent) * Math.PI) / 180
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const margin = parent === 'saturn' ? 0.11 : 0.25
  let edge = primaryRadius(parent) * (parent === 'saturn' ? 2.04 : 1) + margin
  const sizes = ids.map((mid) =>
    mid === 'charon'
      ? 0.354
      : 0.068 + 0.119 * Math.sqrt(moons[mid].radius / 2650),
  )
  const width = 3.23 - edge
  const k = Math.min(1, (width * 0.78) / (2 * sizes.reduce((a, b) => a + b, 0)))
  const gaps = ids.map((mid, i) =>
    i ? Math.log(moons[mid].a / moons[ids[i - 1]].a) : 0.54,
  )
  const remaining = width - 2 * k * sizes.reduce((a, b) => a + b, 0)
  const total = gaps.reduce((a, b) => a + b, 0)
  ids.forEach((mid, i) => {
    const size = sizes[i] * k
    const gap = remaining * (0.75 / ids.length + (0.25 * gaps[i]) / total)
    const midRadius = edge + size + gap * 0.61
    const weight = Math.min(0.55, (0.27 * gap) / Math.max(moons[mid].e, 1e-6))
    bands.set(mid, { size, mid: midRadius, weight, c, s })
    edge += 2 * size + gap
  })
  return bands.get(id)!
}
export function satelliteOffset(id: string, p: Vec3, center: Vec3) {
  const { s, c, mid, weight } = band(id)
  const x = p[0] - center[0],
    y = p[1] - center[1]
  const r = new T.Vector3(-s * x + c * y, p[2] - center[2], c * x + s * y)
  return r.setLength(
    mid + weight * ((r.length() * 149597870.7) / moons[id].a - 1),
  )
}
export function moonTexture(id: string, full = false) {
  const texture = new T.CanvasTexture(moonMap(id, full))
  texture.colorSpace = T.SRGBColorSpace
  texture.wrapS = T.RepeatWrapping
  return texture
}

export function satellites(parent: string, epoch: number, scene: T.Scene) {
  const ids = childrenOf(parent)
  if (!ids.length) return
  const sphere = new T.SphereGeometry(1, 32, 20)
  const center = position(parent, epoch)
  const objects = ids.map((id) => {
    const moon = new T.Mesh(
      shape[id] ? bodyGeometry(id, true) : sphere,
      new T.MeshStandardMaterial({ map: moonTexture(id), roughness: 1 }),
    )
    moon.scale.setScalar(band(id).size)
    const axis = orientation(id).north
    const basis = new T.Group()
    basis.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), axis)
    basis.add(moon)
    const inverse = basis.quaternion.clone().invert()
    const path = orbitPath(id, epoch, 128).map((p) =>
      satelliteOffset(id, p, center),
    )
    const guide = new T.Line(
      new T.BufferGeometry().setFromPoints(path),
      new T.LineBasicMaterial({
        color: moons[id].color,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    )
    scene.add(basis, guide)
    return { id, moon, basis, inverse }
  })
  let lastDay = NaN
  return (day: number) => {
    if (day === lastDay) return day
    lastDay = day
    const origin = position(parent, day)
    for (const { id, moon, basis, inverse } of objects) {
      const offset = satelliteOffset(id, position(id, day), origin)
      basis.position.copy(offset)
      // The same local meridian faces the planet at every date.
      const local = offset.applyQuaternion(inverse)
      if (id === 'hyperion') {
        // Chaotic tumbling approximated with incommensurate spin periods.
        moon.rotation.set(
          Math.sin(day * 0.31),
          day * 0.49,
          Math.cos(day * 0.113),
        )
      } else
        moon.rotation.y =
          id === 'himalia' ? day * 14.4 : Math.atan2(local.z, -local.x)
    }
    return day
  }
}

// Charon and Pluto are mutually locked. Retain the opening meridian for
// inspection and let the parent spin once per orbit in the same direction.
export const plutoSpin = (epoch: number, day: number) =>
  (-(day - epoch) * 2 * Math.PI) / moons.charon.period

/** Project the same orbits orthographically in the Canvas renderer. */
export function canvasMoons(parent: string, epoch: number) {
  const ids = childrenOf(parent)
  if (!ids.length) return
  const center = position(parent, epoch)
  const paths = ids.map((id) => {
    const path = new Path2D()
    for (const v of orbitPath(id, epoch, 96)) {
      const { x, y } = satelliteOffset(id, v, center)
      path.lineTo(x, -y)
    }
    return { id, path }
  })
  return (ctx: CanvasRenderingContext2D, day: number, front: boolean) => {
    ctx.save()
    ctx.scale(1 / 2.24, 1 / 2.24)
    const origin = position(parent, day)
    for (const { id, path } of paths) {
      if (!front) {
        ctx.strokeStyle = moons[id].color + '61'
        ctx.lineWidth = 0.009
        ctx.stroke(path)
      }
      const { x, y, z } = satelliteOffset(id, position(id, day), origin)
      if (z >= 0 !== front) continue
      const r = band(id).size
      const shade = ctx.createRadialGradient(
        x - r * 0.47,
        -y - r * 0.26,
        r * 0.15,
        x,
        -y,
        r,
      )
      shade.addColorStop(0, '#fffbef')
      shade.addColorStop(0.52, moons[id].color)
      shade.addColorStop(1, '#242839')
      ctx.fillStyle = shade
      ctx.beginPath()
      ctx.ellipse(
        x,
        -y,
        r,
        r * (shape[id]?.[0] ?? 1),
        Math.atan2(-y, x),
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
    ctx.restore()
  }
}
