import { asteroids } from '../../data/asteroids'
import { moons } from '../../data/moons'

// Stylized basemaps, not observations. Seed each separately and share the
// CPU copy between close inspection and the parent planet's small globes.
const miniature = new Map<string, HTMLCanvasElement>()
const inspected = new Map<string, HTMLCanvasElement>()
export function moonMap(id: string, full = false) {
  const cache = full ? inspected : miniature
  const last = cache.get(id)
  if (last) return last
  let seed = 17
  for (const ch of id) seed = Math.imul(31, seed) + ch.charCodeAt(0)
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const tile = document.createElement('canvas'),
    c = tile.getContext('2d')!
  tile.width = full ? 1024 : 512
  tile.height = tile.width / 2
  c.scale(tile.width / 1024, tile.width / 1024)
  c.fillStyle = (moons[id] ?? asteroids[id]).color
  c.fillRect(0, 0, 1024, 512)
  const lava = id === 'io',
    gas = id === 'titan',
    frost = id === 'triton'
  const ice = id === 'enceladus' || id === 'europa'
  function stamp(
    x: number,
    y: number,
    r: number,
    pigment: string,
    opacity: number,
  ) {
    c.globalAlpha = opacity
    for (const xx of x < r
      ? [x, x + 1024]
      : x + r > 1024
        ? [x, x - 1024]
        : [x]) {
      const g = c.createRadialGradient(xx, y, 0, xx, y, r)
      g.addColorStop(0, pigment)
      g.addColorStop(1, 'transparent')
      c.fillStyle = g
      c.fillRect(xx - r, y - r, r * 2, r * 2)
    }
  }
  if (gas) {
    const tint = c.createLinearGradient(0, 0, 0, 512)
    for (const [i, color] of [
      '#62503d',
      '#e8a963',
      '#b8752a',
      '#ebb977',
      '#c88347',
    ].entries())
      tint.addColorStop(i / 4, color)
    c.fillStyle = tint
    c.fillRect(0, 0, 1024, 512)
  }
  for (let i = 0; i < 155; i++) {
    const x = rand() * 1024,
      y = rand() * 512,
      r = 20 + rand() * 127
    const pigment =
      rand() < 0.44
        ? '#ffffff'
        : lava
          ? '#aa4621'
          : frost
            ? '#ac5e4c'
            : ice
              ? '#8da9bb'
              : '#382f2c'
    stamp(x, y, r, pigment, gas ? 0.065 : 0.29)
  }
  // Regional signatures are illustrative rather than geographical.
  c.save()
  if (id === 'iapetus') {
    const paint = c.createLinearGradient(0, 0, 1024, 0)
    paint.addColorStop(0, '#352b23')
    paint.addColorStop(0.16, '#514136')
    paint.addColorStop(0.24, '#d7d5c7')
    paint.addColorStop(0.65, '#e7e6dd')
    paint.addColorStop(0.74, '#352b23')
    paint.addColorStop(1, '#352b23')
    c.fillStyle = paint
    c.globalAlpha = 0.82
    c.fillRect(0, 0, 1024, 512)
    c.fillStyle = '#fff2d7'
    c.fillRect(0, 251, 1024, 5)
    c.fillStyle = '#44372a'
    c.fillRect(0, 256, 1024, 4)
  }
  if (id === 'charon' || id === 'amalthea') {
    const pole = c.createLinearGradient(0, 0, 0, 145)
    pole.addColorStop(0, '#731e0b')
    pole.addColorStop(0.52, '#94452b')
    pole.addColorStop(1, 'transparent')
    c.fillStyle = pole
    c.globalAlpha = 0.88
    c.fillRect(0, 0, 1024, 145)
    for (let i = 0; i < 45; i++)
      stamp(rand() * 1024, rand() * 98, 20 + rand() * 61, '#873626', 0.53)
  }
  if (id === 'umbriel' || id === 'himalia' || id === 'proteus') {
    c.globalAlpha = 0.39
    c.fillStyle = '#282533'
    c.fillRect(0, 0, 1024, 512)
  }
  c.restore()
  // Distinct large fractures on ice sheets and ridged cryovolcanic provinces.
  const scarps = ['rhea', 'dione', 'ariel', 'miranda'].includes(id)
  if (ice || frost || id === 'ganymede' || scarps) {
    const crack =
      id === 'europa'
        ? '#723015'
        : scarps
          ? '#fcffff'
          : id === 'ganymede'
            ? '#e6d9b4'
            : '#4696af'
    for (let i = 0; i < (ice ? 230 : 108); i++) {
      const path = new Path2D()
      let x = rand() * 1024,
        y = rand() * 512,
        a = rand() * Math.PI * 2
      path.moveTo(x, y)
      const count = 4 + Math.floor(rand() ** 2 * 62)
      for (let j = 0; j < count; j++) {
        a += rand() * 0.3 - 0.15
        x += Math.cos(a) * 6
        y += Math.sin(a) * 6
        path.lineTo(x, y)
      }
      for (const dx of [-1024, 0, 1024]) {
        c.save()
        c.translate(dx, 0)
        c.strokeStyle = crack
        c.globalAlpha = 0.095
        c.lineWidth = 3.6
        c.stroke(path)
        c.globalAlpha = 0.42
        c.lineWidth = 0.8
        c.stroke(path)
        c.restore()
      }
    }
  }
  if (!gas) {
    const count = Math.min(
      full ? Infinity : 520,
      ice
        ? 240
        : lava
          ? 525
          : id === 'callisto' || id === 'rhea'
            ? 4200
            : id === 'deimos'
              ? 250
              : id === 'hyperion'
                ? 890
                : 1750,
    )
    for (let i = 0; i < count; i++) {
      const x = rand() * 1024,
        y = rand() * 512
      const size =
        (id === 'hyperion' ? 30 : lava ? 7 : ice ? 4 : 12) * rand() ** 7 + 0.55
      if (lava)
        stamp(x, y, size * 4, rand() < 0.5 ? '#971800' : '#fff899', 0.93)
      c.beginPath()
      c.ellipse(
        x,
        y,
        size,
        size * (0.65 + rand() * 0.45),
        rand() * 6.28,
        0,
        Math.PI * 2,
      )
      c.globalAlpha = lava ? 0.81 : 0.42
      c.fillStyle = lava ? '#403336' : '#24293f'
      c.fill()
      c.lineWidth = 0.3 + size * 0.19
      c.strokeStyle = lava ? '#e47015' : '#fcfcf6'
      c.stroke()
    }
  }
  function basin(x: number, y: number, r: number) {
    const bevel = c.createRadialGradient(x + r * 0.12, y + r * 0.1, 0, x, y, r)
    bevel.addColorStop(0, '#f3eee2')
    bevel.addColorStop(0.11, '#989698')
    bevel.addColorStop(0.69, '#655d56')
    bevel.addColorStop(0.83, '#3a3839')
    bevel.addColorStop(0.9, '#fff8e5')
    bevel.addColorStop(1, 'transparent')
    c.fillStyle = bevel
    c.globalAlpha = 0.86
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  if (id === 'mimas' || id === 'phobos') basin(154, 240, 56)
  if (id === 'tethys') basin(217, 218, 72)
  if (id === 'proteus') basin(263, 300, 80)
  if (id === 'umbriel') basin(200, 280, 23)
  if (id === 'amalthea') basin(238, 198, 54)
  if (
    id === 'miranda' ||
    id === 'charon' ||
    id === 'phobos' ||
    id === 'tethys' ||
    id === 'ariel'
  ) {
    for (let i = 0; i < 11; i++) {
      c.beginPath()
      const o = i * (id === 'phobos' ? 14 : 4)
      if (id === 'miranda') {
        c.moveTo(33, 201 + o)
        c.lineTo(167, 340 + o)
        c.lineTo(283, 220 + o)
      } else if (id === 'phobos') {
        c.moveTo(35, 14)
        c.quadraticCurveTo(230, 120 + o, 361, 169 + o)
      } else {
        c.moveTo(21, 250 + o)
        c.bezierCurveTo(114, 153 + o, 188, 337 + o, 447, 253 + o)
      }
      c.lineWidth = i % 2 ? 2 : 3
      c.strokeStyle = i % 2 ? '#ffffff' : '#241f25'
      c.globalAlpha = id === 'phobos' ? 0.28 : 0.57
      c.stroke()
    }
  }
  // Multi-scale relief, wrapped in longitude for seamless spinning.
  c.globalCompositeOperation = 'overlay'
  const noise = document.createElement('canvas')
  const brush = noise.getContext('2d')!
  for (const n of full ? [16, 48, 128, 384] : [16, 48, 128]) {
    noise.width = n * 2 + 2
    noise.height = n
    const image = brush.createImageData(noise.width, n)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < noise.width; x++) {
        const i = (x + y * noise.width) * 4
        const value = x < 2 * n ? rand() * 255 : image.data[i - 8 * n]
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value
        image.data[i + 3] = 255
      }
    brush.putImageData(image, 0, 0)
    c.globalAlpha = gas ? 0.11 : lava ? 0.46 : 0.33
    c.drawImage(noise, -512 / n, 0, 1024 + 1024 / n, 512)
  }
  // Retain a few detailed maps only. The overview uses a smaller cache.
  if (full && cache.size >= 4) cache.delete(cache.keys().next().value!)
  cache.set(id, tile)
  return tile
}
