import { asteroids } from '../../data/asteroids'
import { cameraKeys, renderClock, zoomGestures } from './motion'
import { shape } from './shape'
import { moons } from '../../data/moons'
import { moonMap } from './terrain'
import { canvasMoons, primaryRadius, plutoSpin } from './satellites'
import { conditions, prosperity } from './weather'
import { orientation } from './axis'
import type { CloseState } from '../close'

export function fallback(host: HTMLElement, state: CloseState) {
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d')!
  host.append(canvas)
  canvas.style.cssText =
    'width:100%;height:100%;display:block;cursor:grab;touch-action:none'
  let angle = 0,
    time = 0,
    scale = 1,
    raf = 0,
    prev = 0
  let axis = orientation(state.body)
  const image = new Image()
  let map: HTMLCanvasElement | HTMLImageElement = image
  let epoch = state.day
  const clock = renderClock()
  let panX = 0,
    panY = 0
  let satellites: ReturnType<typeof canvasMoons>
  const load = () => {
    epoch = state.day
    angle = 0
    axis = orientation(state.body)
    clock.update(state.day, true)
    panX = panY = 0
    scale = 1
    satellites = canvasMoons(state.body, state.day)
    if (moons[state.body] || asteroids[state.body])
      map = moonMap(state.body, true)
    else {
      image.src = '/maps/' + state.body + '.jpg'
      map = image
    }
  }
  function draw(t = 0) {
    cancelAnimationFrame(raf)
    if (!state.paused) {
      raf = requestAnimationFrame(draw)
      if (t && t - prev < 15) return
      const dt = t && prev ? Math.min(0.1, (t - prev) / 1000) : 0
      if (t) prev = t
      time += dt
      angle +=
        dt *
        (state.mode === 'planet'
          ? state.body === 'pluto'
            ? 0
            : -axis.rate
          : 0.06)
    }
    const c = ctx,
      w = canvas.width,
      h = canvas.height,
      r = Math.min(w, h) * 0.32 * scale
    c.clearRect(0, 0, w, h)
    c.save()
    c.translate(w / 2 + panX, h / 2 + panY)
    c.scale(r, r)
    if (state.mode === 'planet') {
      const orbitDay = clock.read(t || performance.now())
      satellites?.(c, orbitDay, false)
      c.save()
      const primaryScale = primaryRadius(state.body) / 2.24
      c.scale(primaryScale, primaryScale)
      const center =
        state.body === 'pluto'
          ? 0.515 - plutoSpin(epoch, orbitDay) / (Math.PI * 2)
          : moons[state.body]
            ? 0.186
            : 0.82
      c.rotate(Math.atan2(axis.north.x, axis.north.y))
      function rings(front: boolean) {
        c.globalAlpha = 0.75
        for (const [radius, width, color] of [
          [1.37, 0.27, '#85796b'],
          [1.614, 0.215, '#ddc4a6'],
          [1.913, 0.195, '#a59780'],
        ] as const) {
          c.beginPath()
          c.ellipse(
            0,
            0,
            radius,
            radius * Math.abs(axis.north.z),
            0,
            front ? 0 : Math.PI,
            front ? Math.PI : 2 * Math.PI,
          )
          c.strokeStyle = color
          c.lineWidth = width
          c.stroke()
        }
        c.globalAlpha = 1
      }
      if (state.body === 'saturn') {
        rings(false)
      }
      c.save()
      c.beginPath()
      const form = shape[state.body]
      if (form) {
        const [height, depth, relief] = form
        c.scale(1 - (1 - depth) * Math.sin(angle) ** 2, height)
        for (let i = 0; i < 100; i++) {
          const a = i * 0.02 * Math.PI
          const r =
            0.95 +
            relief * (Math.sin(5 * a + angle) + 0.48 * Math.cos(11 * a + angle))
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
        }
        c.closePath()
      } else c.arc(0, 0, 1, 0, 7)
      c.fillStyle = '#325079'
      c.shadowBlur = 34
      c.shadowColor = '#64acff'
      c.fill()
      c.shadowBlur = 0
      c.clip()
      if (map.width) {
        // Vertical strips approximate a spherical longitude projection.
        for (let i = 0; i < 220; i++) {
          const x = i / 110 - 1,
            y = Math.sqrt(1 - x * x)
          const u =
            (((center + angle / 6.28 + Math.asin(x) / 6.28) % 1) + 1) % 1
          c.drawImage(
            map,
            u * map.width,
            0,
            map.width / 620,
            map.height,
            x,
            -y,
            0.012,
            2 * y,
          )
        }
      }
      const g = c.createRadialGradient(-0.44, -0.31, 0.14, -0.24, -0.18, 1.31)
      g.addColorStop(0, 'transparent')
      g.addColorStop(0.48, '#00031626')
      g.addColorStop(1, '#010311fb')
      c.fillStyle = g
      c.fillRect(-1, -1, 2, 2)
      for (const region of state.regions) {
        const {
          weather: { lat, lon, cloud },
        } = region
        const rad = ((lon + 180) / 360 - center) * Math.PI * 2 - angle
        if (Math.cos(rad) < 0) continue
        const x = Math.sin(rad),
          y = (-Math.sqrt(1 - x * x) * lat) / 90
        const lights = prosperity(region)
        c.fillStyle = region.color
        c.beginPath()
        c.arc(x, y, 0.008 + 0.016 * lights, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = state.body === 'mars' ? '#e5a762' : '#eff8ff'
        c.globalAlpha = cloud * 0.44
        for (let i = 0; i < 6; i++) {
          c.beginPath()
          c.ellipse(
            x + 0.101 * Math.cos(i * 4 + time * 0.08),
            y + 0.074 * Math.sin(i * 3 + time * 0.06),
            0.057,
            0.028,
            -0.35,
            0,
            Math.PI * 2,
          )
          c.fill()
        }
        c.globalAlpha = 1
      }
      c.restore()
      if (state.body === 'saturn') rings(true)
      c.restore()
      satellites?.(c, orbitDay, true)
    } else {
      const blocks: [number, number, number, number, number, string][] = []
      const a = angle - 0.64
      function box(
        x: number,
        z: number,
        size: number,
        height: number,
        color: string,
      ) {
        blocks.push([
          x * Math.cos(a) - z * Math.sin(a),
          z * Math.cos(a) + x * Math.sin(a),
          size,
          height,
          a,
          color,
        ])
      }
      const pc = state.color,
        steel = '#92a9c2',
        dark = '#475f79'
      if (state.mode === 'base') {
        c.beginPath()
        c.ellipse(0, 0.31, 1.23, 0.65, 0, 0, 7)
        c.fillStyle = '#233346'
        c.fill()
        c.strokeStyle = pc
        c.lineWidth = 0.009
        c.stroke()
        for (let i = -2; i <= 2; i++)
          for (let j = -2; j <= 2; j++)
            if (i * i + j * j <= 5) {
              const n = Math.abs(i * 3 + j * 4) % 5
              box(
                i * 0.34,
                j * 0.34,
                0.295,
                (0.1 +
                  n * 0.12 +
                  state.level * 0.03 +
                  Math.log10(1 + state.population) * 0.012) *
                  (1 - 0.65 * state.damage),
                [dark, steel, pc, '#3d638f', '#d0e0ee'][n],
              )
            }
      } else {
        for (let i = -4; i <= 4; i++)
          box(i * 0.3, 0, 0.31, i === 2 ? 0.66 : 0.46, i % 2 ? steel : pc)
        for (const sign of [-1, 1])
          for (let j = -3; j <= 1; j++)
            box(
              j * 0.3,
              0.32 * sign,
              0.29,
              state.kind === 'cargo' ? 0.44 : 0.24,
              j % 2 ? pc : dark,
            )
      }
      blocks.sort((a, b) => a[1] - b[1])
      c.lineWidth = 0.007
      c.strokeStyle = '#162942'
      for (const [x, z, d, h, a, col] of blocks) {
        const corners = Array.from({ length: 4 }, (_, i) => {
          const b = a + Math.PI * (0.25 + 0.5 * i)
          return [
            x + 0.7 * d * Math.cos(b),
            0.27 + 0.51 * (z + 0.7 * d * Math.sin(b)),
          ]
        })
        for (let i = 0; i < 4; i++) {
          const [u, v] = corners[i],
            [m, n] = corners[(i + 1) % 4]
          if (u < m) continue
          c.beginPath()
          c.moveTo(u, v)
          c.lineTo(m, n)
          c.lineTo(m, n - h)
          c.lineTo(u, v - h)
          c.closePath()
          c.fillStyle = col
          c.fill()
          c.stroke()
          c.fillStyle = u - v > m - n && v < n ? '#03071640' : '#03071680'
          c.fill()
          c.beginPath()
          c.moveTo(u, v - h + 0.071)
          c.lineTo(m, n - h + 0.071)
          c.strokeStyle = '#a4efff'
          c.stroke()
          c.strokeStyle = '#162942'
        }
        c.beginPath()
        corners.forEach(([u, v]) => c.lineTo(u, v - h))
        c.closePath()
        c.fillStyle = col
        c.fill()
        c.stroke()
      }
    }
    if (state.mode === 'base' && state.kind !== 'station') {
      const { density, snow, dust, tint } = conditions(state)
      c.strokeStyle = '#' + tint.toString(16)
      c.globalAlpha = 0.8
      c.lineWidth = snow ? 0.014 : 0.006
      for (let i = 0; i < 240 * density; i++) {
        const x = ((i * 1.278 + time * (dust ? 1.4 : 0.34)) % 2.46) - 1.23
        const y =
          ((i * 0.637 + time * (snow || dust ? 0.45 : 2.4)) % 2.06) - 1.01
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + (dust ? 0.063 : 0.009), y + (snow || dust ? 0.009 : 0.058))
        c.stroke()
      }
      c.globalAlpha = 1
      for (let i = 0; i < 22 * state.damage; i++) {
        const h = (time + i * 0.307) % 1
        c.fillStyle = h < 0.3 ? '#ff833f' : '#545a65be'
        c.beginPath()
        c.arc(
          (i % 2 ? 0.36 : -0.49) + h * 0.15,
          -h * 0.66,
          0.024 + h * 0.057,
          0,
          Math.PI * 2,
        )
        c.fill()
      }
    }
    if (state.war) {
      c.strokeStyle = '#ff7843'
      c.lineWidth = 0.01
      c.globalAlpha = 0.58 + 0.42 * Math.cos(9 * time)
      c.beginPath()
      c.moveTo(-1.1, -0.91)
      c.lineTo(0.33 * Math.sin(2 * time), -0.06)
      c.stroke()
    }
    c.restore()
  }
  const resize = new ResizeObserver(() => {
    canvas.width = host.clientWidth
    canvas.height = host.clientHeight
    draw()
  })
  resize.observe(host)
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = (e) => {
    if (e.buttons) {
      angle += e.movementX * 0.01
      draw()
    }
  }
  function scaleBy(f: number) {
    scale = Math.max(0.4, Math.min(4, scale * f))
  }
  const unzoom = zoomGestures(canvas, (factor) => {
    scaleBy(factor)
    draw()
  })
  const keys = cameraKeys((dx, dy, r, f) => {
    panX += dx * canvas.width
    panY += dy * canvas.height
    angle += r
    scaleBy(f)
    draw()
  })
  image.onload = () => draw()
  load()
  return {
    update(s: CloseState) {
      const old = state
      state = s
      clock.update(s.day, s.paused)
      if (s.paused) prev = 0
      if (old.body !== s.body) load()
      if (s.paused || old.paused) draw()
    },
    dispose() {
      image.onload = null
      keys.dispose()
      unzoom()
      resize.disconnect()
      cancelAnimationFrame(raf)
      canvas.remove()
    },
  }
}
