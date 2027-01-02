import { cameraKeys, renderClock, zoomGestures } from './close/motion'
import { satelliteDistance } from './satelliteScale'
import { moons, childrenOf, parentOf } from '../data/moons'
import { kmAU } from './physical'
import { annotate, diskRadius } from './physical'
import { camera, compressedRadius, type View, type Point } from './projection'
import { routes, projectedPath, type FlightProjectionCache } from './flights'
export { compressedRadius } from './projection'
import { position, orbitPath, isLocal, systemOf, type Vec3 } from '../orbit'
import type { Ship, World } from '../sim/types'
import { planets, names } from '../ui/common'
import { sphere, loadSphere } from './spheres'
export type Overlay = { colors: Record<string, string>; trade: boolean }
export type Layers = {
  orbits: boolean
  labels: boolean
  ships: boolean
  belt: boolean
  owners: boolean
}

import { candidates, type Marker, type Choices } from './picking'
const sizes: Record<string, number> = {
  ...Object.fromEntries(
    Object.entries(moons).map(([id, m]) => [id, 3 + m.radius / 700]),
  ),
  sun: 32,
  mercury: 7,
  venus: 14,
  earth: 20,
  moon: 4,
  mars: 12,
  jupiter: 26,
  saturn: 21,
  uranus: 16,
  neptune: 15,
  pluto: 9,
  vesta: 5,
  psyche: 4,
  eros: 3,
}
const tau = Math.PI * 2
const asteroidField = Array.from({ length: 2700 }, (_, i) => {
  const angle = i * 2.39996 + 0.07 * Math.sin(i * 122.73),
    d = 2.1 + (0.98 * ((i * 2213) % 2701)) / 2701 + 0.16 * Math.sin(i)
  return [
    Math.cos(angle) * d,
    Math.sin(angle) * d,
    0.1 * Math.sin(i * 131.37),
  ] as Vec3
})

// The projection helper takes sine of the elevation. Reverse both local
// axes beyond a pole to preserve handedness instead of reflecting the view.
export function orbitCamera(azimuth: number, elevation: number, roll: number) {
  const flip = Math.cos(elevation) < 0 ? Math.PI : 0
  return camera(azimuth + flip, Math.sin(elevation), roll + flip)
}
// A tour can land, spend several days at the port and depart on a
// different leg without changing its ship id. Keep the camera across
// worker snapshots and refit only on a real transition.
export function trackingKey(ship: Ship | undefined, day: number) {
  if (!ship) return ''
  const r = ship.route
  if (!r) return [ship.id, 'port', ship.bodyId].join('/')
  return [
    ship.id,
    r.from,
    r.to,
    r.depart,
    r.arrive,
    day < r.depart ? 'waiting' : day >= r.arrive ? 'port' : 'flying',
  ].join('/')
}

export function mountSystem(
  canvas: HTMLCanvasElement,
  world: World,
  selected: string,
  layers: Layers,
  choose: (s: string, open: boolean) => void,
  onView?: (view: View) => void,
  onChoices?: (choices: Choices) => void,
) {
  const ctx = canvas.getContext('2d')!
  const background = document.createElement('canvas')
  const fixed = background.getContext('2d')!
  let overlay: Overlay | undefined
  let tracked = '',
    leg = '',
    preset: View = 'oblique',
    rotateDrag = false,
    free = false,
    linear = true,
    fit = false,
    follow = false,
    frameBody = false
  let flightCache: FlightProjectionCache = new WeakMap()
  let cameraKey = '',
    epoch = -Infinity
  const lines = new Map<string, Vec3[]>()
  const moonGuides = new Map<
    string,
    { time: number; path: Vec3[]; origin: Vec3 }
  >()
  let ownerWorld: World | undefined
  const ownerColors = new Map<string, string[]>()
  let width = 0,
    height = 0,
    ratio = 1,
    zoom = 1,
    angle = -2.75,
    tilt = Math.asin(0.49),
    roll = 0.105,
    deltaX = 0,
    deltaY = 0,
    frame = 0,
    disposed = false,
    hover = ''
  let targets: Marker[] = []
  let viewX = 0,
    viewY = 0
  function redraw() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw)
  }
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    ratio = Math.min(devicePixelRatio, 2)
    canvas.width = width * ratio
    canvas.height = height * ratio
    redraw()
  })
  resize.observe(canvas)
  for (const id of planets) {
    if (!moons[id] && !sphere(id)) void loadSphere(id).then(redraw)
  }
  function refreshLines(day: number) {
    epoch = day
    for (const id of planets)
      if (id !== 'sun' && !parentOf(id)) lines.set(id, orbitPath(id, day))
  }
  // Preserve the preset's screen scale and origin during free rotation.
  function turn(horizontal: number, vertical: number) {
    if (!free) {
      free = true
      onView?.('free')
    }
    angle = (angle + horizontal) % tau
    tilt = (tilt + vertical) % tau
  }
  const clock = renderClock()
  const keys = cameraKeys((dx, dy, r, factor) => {
    if (factor !== 1) scaleBy(factor)
    deltaX += dx * width
    deltaY += dy * height
    if (r) turn(r, 0)
    redraw()
  })
  const stop = keys.stop
  function draw(now: number) {
    frame = 0
    if (!width || !height) return
    const day = Number.isFinite(clock.read(now)) ? clock.read(now) : world.day
    if (clock.moving(now)) redraw()
    const unit = Math.min(width * 0.85, height * 1.57)
    const rotate = orbitCamera(angle, tilt, roll)
    const flat = preset === 'north'
    const side = preset === 'side'
    const factor = linear
      ? Math.min(width * 0.46, height * (flat ? 0.48 : side ? 1.23 : 0.807)) /
        50
      : flat
        ? Math.min(width, height) * 0.545
        : side
          ? width * 0.52
          : unit
    const originX = width * (!linear && preset === 'oblique' ? 0.54 : 0.5),
      originY =
        height *
        (follow
          ? 0.5
          : flat
            ? 0.56
            : linear && preset === 'oblique' && !follow && !tracked
              ? 0.41
              : 0.5)
    viewX = originX
    viewY = originY
    if (frameBody) {
      frameBody = false
      const extent = Math.max(
        0,
        ...childrenOf(selected).map((id) => moons[id].a * (1 + moons[id].e)),
      )
      zoom = extent
        ? (Math.min(width, height) * 0.36 * kmAU) / (extent * factor)
        : (Math.min(width, height) * 0.22) / diskRadius(selected, factor)
    }
    const ship = world.ships[tracked]
    const keyNow = trackingKey(ship, day)
    if (keyNow !== leg) {
      fit = !!ship
      leg = keyNow
    }
    const route = ship?.route
    const parked =
      ship && (!route || route.from === route.to || day >= route.arrive)
    const localHost =
      route && isLocal(route.from, route.to) ? systemOf(route.from) : ''
    const anchor = follow
      ? selected
      : parked && linear
        ? ship.bodyId
        : localHost || (parked ? systemOf(ship.bodyId) : '')
    const refs = new Map<string, Vec3>(),
      projectedRefs = new Map<string, Point>()
    function reference(host: string) {
      const cached = refs.get(host)
      if (cached) return cached
      const v = position(host, day)
      refs.set(host, v)
      return v
    }
    function hostPoint(host: string) {
      const cached = projectedRefs.get(host)
      if (cached) return cached
      const v = project(reference(host))
      projectedRefs.set(host, v)
      return v
    }
    const center: Vec3 = anchor ? reference(anchor) : [0, 0, 0]
    const centerDistance = linear ? 0 : Math.hypot(...center)
    const centerScale = centerDistance
      ? compressedRadius(centerDistance) / centerDistance
      : 1
    let dockX = 0,
      dockY = 0
    function project(v: Vec3): Point {
      const d = linear ? 0 : Math.hypot(...v)
      const scale = d ? compressedRadius(d) / d : 1
      const [x, y] = rotate([
        v[0] * scale - center[0] * centerScale,
        v[1] * scale - center[1] * centerScale,
        v[2] * scale - center[2] * centerScale,
      ])
      const k = factor * zoom
      return [
        originX + deltaX + x * k - dockX,
        originY + deltaY + y * k - dockY,
      ]
    }
    const magnification = () =>
      Math.max(0.68, Math.min(1.42, unit / 1030)) *
      Math.pow(Math.min(4, zoom), 0.37) *
      (linear ? Math.min(1, 0.3 * Math.sqrt(zoom)) : flat ? 0.78 : 1)
    let mag = magnification()
    function relative(
      v: Vec3,
      time: number,
      host = 'earth',
      sample?: Vec3,
    ): Point {
      if (linear && time === day) return project(v)
      const ref =
        sample ?? (time === day ? reference(host) : position(host, time))
      const [x, y] = rotate([v[0] - ref[0], v[1] - ref[1], v[2] - ref[2]])
      const [cx, cy] = hostPoint(host)
      if (linear) return [cx + x * factor * zoom, cy + y * factor * zoom]
      const distance = Math.hypot(v[0] - ref[0], v[1] - ref[1], v[2] - ref[2])
      const k = distance
        ? (mag * satelliteDistance(host, distance * kmAU)) / distance
        : 0
      return [cx + x * k, cy + y * k]
    }

    if (fit) {
      fit = false
      deltaX = deltaY = 0
      zoom = 1
      mag = magnification()
      if (parked) {
        zoom = linear
          ? (Math.min(width, height) * 0.175) / diskRadius(ship.bodyId, factor)
          : 1
        mag = magnification()
        deltaX = width / 2 - originX
        deltaY = height / 2 - originY
      } else if (route) {
        const bounds = () => {
          projectedRefs.clear()
          const points = projectedPath(route, project, relative, day)
          if (day < route.depart) {
            const parent = parentOf(route.from)
            if (!localHost || parent)
              for (const p of orbitPath(route.from, day, 64))
                points.push(parent ? relative(p, day, parent) : project(p))
          }
          const xs = points.map((p) => p[0]),
            ys = points.map((p) => p[1])
          return {
            l: Math.min(...xs),
            h: Math.max(...xs),
            t: Math.min(...ys),
            b: Math.max(...ys),
          }
        }
        const box = bounds()
        let fitScale = Math.min(
          (width * 0.68) / Math.max(1e-10, box.h - box.l),
          (height * 0.58) / Math.max(1e-10, box.b - box.t),
        )
        if (localHost && !linear) fitScale = fitScale ** (1 / 0.37)
        zoom = Math.max(0.42, Math.min(linear ? 3e9 : 2.25, fitScale))
        mag = magnification()
        const { l, h, t, b } = bounds()
        deltaX = (width - l - h) / 2
        deltaY = (height - t - b) / 2
      }
      projectedRefs.clear()
    }

    if (parked && !linear) {
      const host = parentOf(ship.bodyId)
      if (host) {
        const [x, y] = relative(reference(ship.bodyId), day, host)
        dockX = x - originX - deltaX
        dockY = y - originY - deltaY
        projectedRefs.clear()
      }
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    const circle = (x: number, y: number, r: number) => {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, tau)
    }
    const line = (
      points: Vec3[],
      color: string,
      weight: number,
      closed = false,
      ctx = canvas.getContext('2d')!,
    ) => {
      ctx.strokeStyle = color
      ctx.lineWidth = weight
      ctx.beginPath()
      for (const p of points) ctx.lineTo(...project(p))
      if (closed) ctx.closePath()
      ctx.stroke()
    }
    // Rasterize orbital guides and the asteroid belt only when the view changes.
    if (
      Math.abs(epoch - day) > 365 ||
      (zoom > 100 && zoom < 2500 && Math.abs(epoch - day) > 1)
    )
      refreshLines(day)
    const key = [
      linear,
      preset,
      roll,
      ratio,
      anchor ? day : 0,
      anchor,
      width,
      height,
      zoom,
      angle,
      tilt,
      deltaX,
      deltaY,
      originX,
      originY,
      dockX,
      dockY,
      selected,
      layers.orbits,
      layers.belt,
      epoch,
    ].join('/')
    if (cameraKey !== key) {
      cameraKey = key
      flightCache = new WeakMap()
      if (
        background.width !== canvas.width ||
        background.height !== canvas.height
      ) {
        background.width = canvas.width
        background.height = canvas.height
      }
      fixed.setTransform(ratio, 0, 0, ratio, 0, 0)
      fixed.clearRect(0, 0, width, height)
      if (layers.orbits)
        for (const [id, points] of lines)
          if (!linear || zoom < 2500)
            line(
              points,
              selected === id
                ? '#56d9ffcc'
                : id === 'pluto'
                  ? '#e8ba89c5'
                  : '#9ebfe08a',
              selected === id ? 1.6 : id === 'pluto' ? 1.25 : 0.9,
              true,
              fixed,
            )
      if (layers.belt && zoom < 100) {
        for (let i = 0; i < asteroidField.length; i++) {
          const [x, y] = project(asteroidField[i])
          const size = (0.38 + (i % 10) * 0.12) * mag
          fixed.fillStyle = i % 7 ? '#abc2dc66' : '#bcc7cebd'
          fixed.fillRect(x, y, size, size)
        }
      }
    }
    if (width && height) ctx.drawImage(background, 0, 0, width, height)
    const localBodies = planets.filter((id) => {
      const m = moons[id]
      if (!m)
        return (
          id !== 'moon' || !linear || id === selected || factor * zoom > 7000
        )
      if (id === selected) return true
      if (!linear)
        return (
          m.parent ===
          (localHost || (parked ? anchor : parentOf(selected)) || selected)
        )
      const reach = (m.a / kmAU) * factor * zoom
      if (reach < 17 && !(follow && m.parent === selected)) return false
      const [x, y] = hostPoint(m.parent)
      return (
        x > -reach * (1.01 + m.e) &&
        x < width + reach * (1.01 + m.e) &&
        y > -reach * (1.01 + m.e) &&
        y < height + reach * (1.01 + m.e)
      )
    })
    for (const id of localBodies) {
      const host = parentOf(id)
      if (!host) continue
      if (
        moons[id] &&
        !sphere(id) &&
        (!linear ||
          diskRadius(id, factor * zoom) >= 0.35 ||
          id === selected ||
          hover === id ||
          layers.labels)
      )
        void loadSphere(id).then(redraw)
      if (!layers.orbits || (!linear && id === 'moon')) continue
      // Galilean and other satellite planes are fixed to J2000. Reuse
      // their samples in the host frame. The Earth's Moon precesses.
      let guide = moonGuides.get(id)
      if (!guide || (id === 'moon' && Math.abs(guide.time - day) > 0.5)) {
        guide = {
          time: day,
          path: orbitPath(id, day, 128),
          origin: reference(host),
        }
        moonGuides.set(id, guide)
      }
      ctx.beginPath()
      for (const p of guide.path)
        ctx.lineTo(...relative(p, guide.time, host, guide.origin))
      ctx.strokeStyle = selected === id ? '#56d9ffcc' : '#9ebfe08a'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    targets = []
    const marks = routes(
      ctx,
      world,
      tracked,
      hover,
      project,
      relative,
      layers.ships,
      day,
      flightCache,
      overlay?.trade,
    )
    const bodies = localBodies
      .map((id) => {
        const v = reference(id)
        const [x, y] = parentOf(id)
          ? relative(v, day, parentOf(id))
          : project(v)
        const r = linear ? diskRadius(id, factor * zoom) : sizes[id] * mag
        return { id, x, y, r, depth: rotate(v)[2] }
      })
      .sort(
        (a, b) =>
          Number(b.id === 'sun') - Number(a.id === 'sun') || a.depth - b.depth,
      )
      .sort((p, q) => Number(p.id === selected) - Number(q.id === selected))
    if (layers.owners && ownerWorld !== world) {
      ownerWorld = world
      ownerColors.clear()
      for (const base of Object.values(world.bases)) {
        const colors = ownerColors.get(base.bodyId) ?? []
        const color = world.factions[base.ownerId].color
        if (!colors.includes(color)) colors.push(color)
        ownerColors.set(base.bodyId, colors)
      }
    }
    const occupied: Point[] = []
    for (const m of bodies) {
      const { id, x, y, r } = m,
        active = id === selected,
        hot = id === hover
      const sun = id === 'sun',
        saturn = id === 'saturn'
      if (
        x + r * 6.3 < 0 ||
        x - r * 6.3 > width ||
        y + r * 6.3 < 0 ||
        y - r * 6.3 > height
      )
        continue
      targets.push({ ...m, r: Math.max(r + 3, 7) })
      if (linear && r < 0.35) continue
      const [sx, sy] = project([0, 0, 0])
      const img = sphere(id, Math.atan2(sy - y, sx - x))
      const aura = sun ? (linear ? 6.2 : 3) : active ? 2.4 : 1.35
      const grad = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * aura)
      if (sun) {
        grad.addColorStop(0, '#ffffca')
        grad.addColorStop(0.024, '#ffbe43eb')
        grad.addColorStop(0.067, '#ff8209a8')
        grad.addColorStop(0.17, '#ff68075c')
        grad.addColorStop(0.38, '#ff54021c')
        grad.addColorStop(1, '#f6450200')
      } else {
        grad.addColorStop(0, active ? '#26bfff77' : '#85baff38')
        grad.addColorStop(1, '#52bcff00')
      }
      ctx.fillStyle = grad
      circle(x, y, r * aura)
      ctx.fill()
      if (sun) {
        ctx.save()
        ctx.translate(x, y)
        ctx.globalCompositeOperation = 'lighter'
        for (let i = 0; i < 490; i++) {
          ctx.rotate(2.4)
          ctx.lineWidth = 1 + Math.abs(Math.cos(i)) * 2
          ctx.strokeStyle = '#f8761717'
          ctx.beginPath()
          ctx.moveTo(r, 0)
          ctx.quadraticCurveTo(
            r * (1.04 + 0.27 * Math.sin(i * 21.31)),
            r * 0.09,
            r * 0.97,
            r * 0.13,
          )
          ctx.stroke()
        }
        ctx.restore()
      }
      function rings(front: boolean) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(-0.32)
        for (let i = 116; i < 211; i += 2) {
          ctx.strokeStyle =
            i === 174 || i === 176
              ? '#92887730'
              : 'rgba(230,207,169,' +
                (0.46 + 0.25 * Math.sin(i * 1.3) + 0.15 * Math.cos(i / 6)) +
                ')'
          ctx.lineWidth = 0.03 * r
          ctx.beginPath()
          ctx.ellipse(
            0,
            0,
            (r * i) / 100,
            (r * i) / 350,
            0,
            front ? 0 : Math.PI,
            front ? Math.PI : tau,
          )
          ctx.stroke()
        }
        ctx.restore()
      }
      if (saturn) rings(false)
      if (img) ctx.drawImage(img, x - r, y - r, r * 2, r * 2)
      else {
        circle(x, y, r)
        ctx.fillStyle = sun ? '#ffb229' : '#839fbf'
        ctx.fill()
      }
      if (saturn) rings(true)
      if (active || hot) {
        const R = r * (saturn ? 2.2 : 1) + 8
        circle(x, y, R)
        ctx.strokeStyle = active ? '#56dcff' : 'white'
        ctx.lineWidth = 1.3
        ctx.stroke()
        for (let j = 0; j < 4; j++) {
          ctx.beginPath()
          ctx.arc(x, y, R + 4, j * 1.571 - 0.16, j * 1.571 + 0.16)
          ctx.lineWidth = 2.8
          ctx.stroke()
        }
      }
      const tint = overlay?.colors[id]
      if (tint) {
        ctx.beginPath()
        ctx.arc(x, y, Math.max(8, r + 5), 0, tau)
        ctx.lineWidth = 3
        ctx.strokeStyle = tint
        ctx.stroke()
      }
      const owners = ownerColors.get(id)
      if (layers.owners && owners?.length && id !== 'earth')
        owners.forEach((c, i) => {
          ctx.fillStyle = c
          circle(x + (i - owners.length / 2) * 7, y - r - 16, 2.7)
          ctx.fill()
        })
    }
    if (linear)
      annotate(
        ctx,
        bodies,
        selected,
        hover,
        width,
        height,
        layers.labels,
        targets,
        factor * zoom,
      )
    else
      for (const { x, y, id, r } of bodies.reverse()) {
        if (x < -5 || y < -5 || x > width + 5 || y > height + 5) continue

        const active = id === selected
        if (
          (!layers.labels && !active && id !== hover) ||
          (id === 'moon' && zoom < 1.6 && !active && hover !== id)
        )
          continue
        const label = names[id]
        ctx.font =
          (active ? 'bold 16' : '500 14') + 'px "Noto Sans JP",sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const w = ctx.measureText(label).width + 18
        let ly = y + r + (active ? 31 : 18)
        if (((id === 'neptune' && ly > 56) || ly > height - 12) && y > r + 29)
          ly = y - r - 17
        for (let i = 0; i < 6; i++) {
          if (
            occupied.every(
              (p) => Math.abs(x - p[0]) > 52 || Math.abs(ly - p[1]) > 24,
            ) &&
            bodies.every(
              (p) =>
                Math.abs(x - p.x) > p.r * (p.id === 'saturn' ? 2 : 1) + 20 ||
                Math.abs(ly - p.y) > p.r + 6,
            )
          )
            break
          ly = i === 0 ? y - r - 19 : ly - 22
        }
        occupied.push([x, ly])
        if (active) {
          ctx.fillStyle = '#092637ef'
          ctx.strokeStyle = '#30d3ffbc'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.roundRect(x - w / 2, ly - 13, w, 26, 5)
          ctx.fill()
          ctx.stroke()
        }
        ctx.fillStyle = active ? '#6ce5ff' : '#f3f7ff'
        ctx.shadowColor = '#000'
        ctx.shadowBlur = 4
        ctx.fillText(label, x, ly)
        ctx.shadowBlur = 0
        targets.push({ id, x, y: ly, r: w / 2, labelHeight: 26 })
      }
    for (const m of marks) {
      m.draw()
      targets.push(m)
    }
  }
  let drag: Point | undefined,
    moved = false
  function hit(e: PointerEvent) {
    return candidates(targets, e.offsetX, e.offsetY, e.pointerType === 'touch')
  }
  function clearHover() {
    if (!hover) return
    hover = ''
    canvas.style.cursor = 'grab'
    redraw()
  }
  canvas.onpointerleave = clearHover
  canvas.onpointercancel = () => {
    drag = undefined
    clearHover()
  }
  function scaleBy(f: number, x = viewX, y = viewY) {
    const k = Math.max(0.42, Math.min(linear ? 3e9 : 7, zoom * f)) / zoom
    zoom *= k
    deltaX = deltaX * k + (x - viewX) * (1 - k)
    deltaY = deltaY * k + (y - viewY) * (1 - k)
    redraw()
  }
  const unzoom = zoomGestures(canvas, scaleBy)
  canvas.onlostpointercapture = () => {
    drag = undefined
  }
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onpointerdown = (e) => {
    drag = [e.offsetX, e.offsetY]
    moved = false
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag) {
      const id = hit(e)[0] ?? ''
      if (hover !== id) {
        hover = id
        canvas.style.cursor = id ? 'pointer' : 'grab'
        redraw()
      }
      return
    }
    const dx = e.offsetX - drag[0],
      dy = e.offsetY - drag[1]
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
    moved = true
    drag = [e.offsetX, e.offsetY]
    if (rotateDrag || e.buttons === 2 || e.shiftKey) {
      turn(-dx * 0.006, dy * 0.006)
    } else {
      deltaX += dx
      deltaY += dy
    }
    redraw()
  }
  canvas.onpointerup = (e) => {
    drag = undefined
    if (moved || e.button !== 0) return
    const ids = hit(e)
    if (ids.length > 1 && onChoices) {
      clearHover()
      onChoices({ x: e.offsetX, y: e.offsetY, ids })
    } else if (ids.length) choose(ids[0], false)
  }
  canvas.ondblclick = (e) => {
    const ids = hit(e as PointerEvent)
    if (ids.length === 1) choose(ids[0], true)
  }
  function orient(view: View) {
    frameBody = follow
    stop()
    free = false
    preset = view === 'free' ? 'oblique' : view
    angle = view === 'north' ? 0 : view === 'side' ? -0.354 : -2.75
    tilt =
      view === 'north' ? Math.PI / 2 : view === 'side' ? 0 : Math.asin(0.49)
    roll = view === 'oblique' ? 0.105 : 0
    zoom = 1
    deltaX = deltaY = 0
    fit = !!tracked
    redraw()
  }
  return {
    orient,
    setRotationDrag(enabled: boolean) {
      rotateDrag = enabled
    },
    releaseFocus() {
      if (follow) this.overview()
    },
    overview() {
      stop()
      zoom = 1
      follow = frameBody = fit = false
      deltaX = deltaY = 0
      redraw()
    },
    frame(body: boolean) {
      stop()
      linear = true
      zoom = body ? 1 : 25
      follow = frameBody = body
      fit = false
      deltaX = deltaY = 0
      redraw()
    },
    distance(value: boolean) {
      linear = value
      follow = frameBody = false
      zoom = 1
      deltaX = deltaY = 0
      fit = !!tracked
      redraw()
    },
    update(
      w: World,
      id: string,
      l: Layers,
      shipId = '',
      renderDay = w.day,
      paused = false,
      nextOverlay?: Overlay,
    ) {
      overlay = nextOverlay
      clock.update(renderDay, paused)
      if (follow && selected !== id) {
        frameBody = true
        deltaX = deltaY = 0
      }
      if (tracked !== shipId) {
        follow = frameBody = false
        tracked = shipId
        fit = !!shipId
        if (!tracked) {
          deltaX = deltaY = 0
          zoom = 1
        }
      }
      world = w
      selected = id
      layers = l
      redraw()
    },
    scaleBy,
    reset() {
      follow = false
      zoom = 1
      orient('oblique')
      onView?.('oblique')
      deltaX = deltaY = 0
      redraw()
    },
    dispose() {
      disposed = true
      keys.dispose()
      unzoom()
      canvas.onlostpointercapture = null
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointerleave =
        canvas.onpointercancel =
          null
      canvas.ondblclick = canvas.oncontextmenu = canvas.onwheel = null
      resize.disconnect()
      cancelAnimationFrame(frame)
    },
  }
}
