import { asteroids } from '../data/asteroids'
import { moons } from '../data/moons'
import { moonMap } from './close/terrain'
// Pre-shade small, exaggerated bodies once. No GPU or per-frame texture uploads for the overview.
const sprites = new Map<string, HTMLCanvasElement>()
const maps = new Map<string, Uint8ClampedArray>()
async function texture(body: string) {
  if (maps.has(body)) return maps.get(body)!
  const im = moons[body] || asteroids[body] ? moonMap(body) : new Image()
  if (im instanceof HTMLImageElement) {
    im.src = '/small/' + body + '.jpg'
    await im.decode()
  }
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(im, 0, 0, 512, 256)
  const pixels = ctx.getImageData(0, 0, 512, 256).data
  if (!moons[body]) maps.set(body, pixels)
  return pixels
}
export async function loadSphere(id: string) {
  const tex = await texture(id)
  const cloud = id === 'earth' ? await texture('clouds') : null
  const canvas = document.createElement('canvas')
  const n = id === 'sun' ? 384 : 192
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!,
    img = ctx.createImageData(n, n)
  for (let i = 0; i < n * n; i++) {
    const x = (2 * ((i % n) + 0.5)) / n - 1,
      y = (2 * (Math.floor(i / n) + 0.5)) / n - 1,
      z = Math.sqrt(1 - x * x - y * y)
    if (!(z > 0)) continue
    const u =
      (Math.atan2(x, z) / Math.PI / 2 + (id === 'earth' ? 0.81 : 0.5) + 1) % 1
    const j =
      4 *
      (Math.floor(u * 512) +
        512 * Math.floor((Math.asin(y) / Math.PI + 0.5) * 256))
    const lum = 0.5 + 0.5 * z
    for (let k = 0; k < 3; k++) {
      let c = tex[j + k]
      if (cloud) c = c * [0.75, 1.28, 1.58][k] + cloud[j] * 0.89
      const edge = Math.pow(1 - z, 2.3)
      let value =
        c * (0.115 + 1.26 * Math.pow(lum, 0.53)) +
        edge * (cloud ? [45, 159, 255][k] : 42)
      if (id === 'sun') {
        const a = (tex[j + 1] + tex[j] * 0.35) / 255
        value =
          [255, 56 + Math.pow(a, 1.45) * 183, Math.pow(a, 3) * 127][k] +
          edge * 105
      }
      img.data[i * 4 + k] = value
    }
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  sprites.set(id, canvas)
}
// Reuse the texture and update the terminator when the projected Sun moves.
const lit = new Map<string, { phase: number; img: HTMLCanvasElement }>()
export function sphere(id: string, angle?: number) {
  const src = sprites.get(id)
  if (!src || angle === undefined || id === 'sun') return src
  const phase = Math.round(angle * 48)
  let light = lit.get(id)
  if (light?.phase === phase) return light.img
  const img = light?.img ?? document.createElement('canvas')
  const n = src.width
  if (!light) img.width = img.height = n
  const c = img.getContext('2d')!
  c.globalCompositeOperation = 'copy'
  c.drawImage(src, 0, 0)
  c.globalCompositeOperation = 'source-atop'
  const r = n / 2,
    x = r * Math.cos(angle),
    y = r * Math.sin(angle)
  const shade = c.createLinearGradient(r - x, r - y, r + x, r + y)
  shade.addColorStop(0, '#02081aff')
  shade.addColorStop(0.27, '#02071be8')
  shade.addColorStop(0.45, '#01091966')
  shade.addColorStop(0.64, '#02122700')
  shade.addColorStop(1, '#fff0d528')
  c.fillStyle = shade
  c.fillRect(0, 0, n, n)
  lit.set(id, { img, phase })
  return img
}
