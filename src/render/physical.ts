import { asteroids } from '../data/asteroids'
import { moons } from '../data/moons'
import { sphere } from './spheres'
import { names } from '../ui/common'
// Mean radii, km (JPL Solar System Dynamics). IAU nominal solar radius.
export const kmAU = 149597870.7
export const radius: Record<string, number> = {
  ...Object.fromEntries(Object.entries(moons).map(([id, m]) => [id, m.radius])),
  sun: 695700,
  mercury: 2439.4,
  venus: 6051.8,
  earth: 6371.0084,
  moon: 1737.4,
  mars: 3389.5,
  jupiter: 69911,
  saturn: 58232,
  uranus: 25362,
  neptune: 24622,
  pluto: 1188.3,
  vesta: 262.7,
  psyche: 111.5,
  eros: 8.42,
}
export const diskRadius = (id: string, pxAU: number) =>
  (radius[id] / kmAU) * pxAU
import type { Marker } from './picking'
const tau = 2 * Math.PI
// Named without asking, wherever the name does not cover another one.
export const landmarks = new Set([
  'sun',
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
])
const tones: Record<string, string> = {
  ...Object.fromEntries(Object.entries(moons).map(([id, m]) => [id, m.color])),
  sun: '#ffcc71',
  mercury: '#c0baba',
  venus: '#f8cc7d',
  earth: '#52daff',
  moon: '#ccc',
  mars: '#ff976c',
  jupiter: '#eac8a2',
  saturn: '#e7cc99',
  uranus: '#a6f3ff',
  neptune: '#80a4ff',
  pluto: '#ffba7c',
  ...Object.fromEntries(
    Object.entries(asteroids).map(([id, a]) => [id, a.color]),
  ),
}
export function scaleBar(
  c: CanvasRenderingContext2D,
  width: number,
  height: number,
  px: number,
) {
  const unit = px > 1200 ? kmAU : 1
  const target = (92 / px) * unit
  const power = 10 ** Math.floor(Math.log10(target))
  const length =
    [1, 2, 5, 10].reduce((a, b) =>
      Math.abs(b * power - target) < Math.abs(a * power - target) ? b : a,
    ) * power
  const w = (length * px) / unit
  const x = width - 22 - w,
    y = height - 183
  if (width < 640 || height < 340) return
  c.save()
  c.font = '12px sans-serif'
  c.fillStyle = c.strokeStyle = '#b6cce2'
  c.lineWidth = 1
  c.shadowColor = '#040819'
  c.shadowBlur = 4
  c.textAlign = 'right'
  c.textBaseline = 'bottom'
  c.fillText(
    length.toLocaleString('ja-JP', { maximumSignificantDigits: 3 }) +
      (unit === 1 ? ' AU' : ' km'),
    width - 22,
    y - 5,
  )
  c.beginPath()
  c.moveTo(x, y - 4)
  c.lineTo(x, y)
  c.lineTo(x + w, y)
  c.lineTo(x + w, y - 4)
  c.stroke()
  c.restore()
}
// Irrespective of disk size, markers refer to the projected center, not a
// display radius. A leader points at the object when its name has to move.
export function annotate(
  c: CanvasRenderingContext2D,
  bodies: Marker[],
  selected: string,
  hover: string,
  width: number,
  height: number,
  labels: boolean,
  targets: Marker[],
  pxAU: number,
) {
  const occupied: { x: number; y: number; w: number }[] = []
  const list = bodies.filter(
    ({ x, y, id }) =>
      x >= 0 &&
      x <= width &&
      y >= 0 &&
      y <= height &&
      (id !== 'moon' || id === selected || pxAU > 7000),
  )
  const [sx, sy] = [
    bodies.find((b) => b.id === 'sun')!.x,
    bodies.find((b) => b.id === 'sun')!.y,
  ]
  c.save()
  for (const m of list) {
    const { x, y, id, r } = m
    if (r >= 3) continue
    c.save()
    c.fillStyle = tones[id]
    c.shadowBlur = 10
    c.shadowColor = tones[id]
    c.beginPath()
    c.arc(x, y, id === 'sun' ? 4 : 3.5, 0, tau)
    c.fill()
    c.restore()
    if (
      !labels &&
      id !== selected &&
      id !== hover &&
      list.every((p) => p === m || Math.hypot(p.x - x, p.y - y) > 20)
    ) {
      c.strokeStyle = tones[id] + '99'
      c.lineWidth = 1
      c.beginPath()
      c.arc(x, y, 8, 0, tau)
      c.stroke()
    }
    if (id === selected || id === hover || id === 'sun') {
      c.strokeStyle = tones[id]
      c.lineWidth = 1
      c.beginPath()
      c.arc(x, y, id === 'sun' ? 6 : 8, 0, tau)
      c.stroke()
    }
  }
  const focus = (m: Marker) => (m.id === selected ? 0 : m.id === 'sun' ? 1 : 2)
  list.sort((a, b) => focus(a) - focus(b))
  for (const m of list) {
    const { x, y, id, r } = m
    const active = id === selected || id === hover
    if (!labels && !active && !landmarks.has(id)) continue
    const tiny = r < 3,
      icon = tiny && width > 550
    const color = active ? '#5edeff' : tones[id]
    c.font =
      (active ? 'bold 15' : '500 14') + 'px "Noto Sans CJK JP", sans-serif'
    const label = names[id],
      w = c.measureText(label).width + 20 + (icon ? 26 : 0)
    const crowded = list.some(
      (p) => p !== m && Math.hypot(x - p.x, y - p.y) < 80,
    )
    const initial = id === 'sun' ? -Math.PI / 2 : Math.atan2(y - sy, x - sx)
    let best = Infinity,
      X = x,
      Y = y
    for (const dist of [0, 30, 65, 99, 140, 192]) {
      for (let n = 0; n < 24; n++) {
        const angle = initial + (Math.ceil(n / 2) * (n % 2 ? 1 : -1) * tau) / 24
        const d =
          dist + Math.max(r + 27, crowded ? Math.min(width * 0.14, 96) : 52)
        const u = x + (d + w * 0.25) * Math.cos(angle),
          v = y + d * Math.sin(angle)
        let cost = n * 2 + dist
        if (
          u < w / 2 + 9 ||
          u > width - w / 2 - 9 ||
          v < 18 ||
          v > height - 20 ||
          (v < 83 && (u < 373 || u > width - 234)) ||
          (v > height - 80 && (u < 412 || u > width - 250)) ||
          (u > width - 112 && v > height - 220)
        )
          cost += 10000
        for (const p of occupied)
          if (Math.abs(p.x - u) < (w + p.w) / 2 + 9 && Math.abs(p.y - v) < 38)
            cost += 2000
        for (const p of list)
          if (
            Math.abs(p.x - u) < w / 2 + p.r + 8 &&
            Math.abs(p.y - v) < p.r + 16
          )
            cost += 1000
        if (cost < best) {
          X = u
          Y = v
          best = cost
        }
      }
      if (best <= dist + 22) break
    }
    if (best > 9000 || (!labels && !active && best >= 1000)) continue
    occupied.push({ x: X, y: Y, w })
    const dir = Math.atan2(Y - y, X - x)
    c.strokeStyle = active ? color : color + '99'
    c.lineWidth = active ? 1.35 : 0.9
    c.beginPath()
    c.moveTo(x + (r + 4) * Math.cos(dir), y + (r + 4) * Math.sin(dir))
    c.lineTo(X, Y)
    c.stroke()
    c.fillStyle = active ? '#082539f5' : '#091220ec'
    c.strokeStyle = active ? color : '#334862'
    c.beginPath()
    c.roundRect(X - w / 2, Y - 15, w, 30, 6)
    c.fill()
    c.stroke()
    if (icon) {
      const img = sphere(id, -2.35)
      if (img) c.drawImage(img, X - w / 2 + 5, Y - 11, 22, 22)
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = active ? color : '#e4edf8'
    c.fillText(label, X + (icon ? 12 : 0), Y)
    targets.push({ id, x: X, y: Y, r: w / 2, labelHeight: 30 })
  }
  c.restore()
  scaleBar(c, width, height, pxAU)
}
