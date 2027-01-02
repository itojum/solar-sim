import { loadRatio } from '../sim/freighter'
import { parentOf } from '../data/moons'
import {
  isLocal,
  systemOf,
  position,
  routePosition,
  type Route,
  type Vec3,
} from '../orbit'
import type { World } from '../sim/types'
import type { Point } from './projection'
import { names } from '../ui/common'
type Projection = (p: Vec3) => Point
type Relative = (p: Vec3, day: number, host: string, reference?: Vec3) => Point

type Sample = {
  day: number
  p: Vec3
  origin?: Vec3
  offset: Vec3
  radius2: number
}
type Trace = { samples: Sample[]; host?: string }
const paths = new Map<string, Trace>()
// 同じ世界を描き直す間は航路オブジェクトが変わらない。文字列キーの組み立ては
// Workerから新しい世界が届いたときだけにする。
const known = new WeakMap<Route, Trace>()

function trace(route: Route): Trace {
  const seen = known.get(route)
  if (seen) return seen
  const path = resolve(route)
  known.set(route, path)
  return path
}
function resolve(route: Route): Trace {
  const { depart, arrive, r1, v1, from, to } = route
  const key = [
    from,
    to,
    depart,
    arrive,
    route.cruise?.level,
    ...r1,
    ...v1,
  ].join('/')
  const cached = paths.get(key)
  if (cached) return cached
  const host = isLocal(from, to) ? systemOf(from) : undefined
  const sample = (day: number): Sample => {
    const p = routePosition(route, day)
    const origin = host ? position(host, day) : undefined
    const offset: Vec3 = origin
      ? [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]]
      : p
    const radius2 = offset[0] ** 2 + offset[1] ** 2 + offset[2] ** 2
    return { p, origin, offset, radius2, day }
  }
  const samples = [sample(depart)]
  const end = sample(arrive)
  // Equal time steps miss the tight bend at perihelion. Limit the chord length
  // relative to the local separation, using the same moving origin as the map.
  const limit = host ? 0.085 ** 2 : 0.022 ** 2
  const minRadius2 = host
    ? Math.max(1e-12, 0.001 * Math.max(samples[0].radius2, end.radius2))
    : 1e-8
  function append(a: Sample, b: Sample, depth: number) {
    const r = a.offset,
      q = b.offset
    const chord2 = (r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2 + (r[2] - q[2]) ** 2
    const scale = Math.max(minRadius2, Math.min(a.radius2, b.radius2))
    if (
      depth < 5 ||
      (chord2 > limit * scale && depth < 26 && samples.length < 2048)
    ) {
      const mid = sample((a.day + b.day) / 2)
      append(a, mid, depth + 1)
      append(mid, b, depth + 1)
    } else samples.push(b)
  }
  append(samples[0], end, 0)
  // 長期の世界では100隻以上が同時に航行する。
  if (paths.size >= 512) paths.delete(paths.keys().next().value!)
  const path = { samples, host }
  paths.set(key, path)
  return path
}

// Find the exact split on a non-uniform grid without snapping fractional days.
function split(r: Route, day: number) {
  const { samples, host } = trace(r)
  const time = Math.max(r.depart, Math.min(r.arrive, day))
  let lo = 0,
    hi = samples.length - 1
  while (lo < hi) {
    const i = (lo + hi) >>> 1
    if (samples[i].day < time) lo = i + 1
    else hi = i
  }
  const exact = samples[lo].day === time
  const now = exact ? samples[lo].p : routePosition(r, time)
  return { samples, host, time, now, index: lo, after: lo + Number(exact) }
}

export function flight(route: Route, day: number) {
  const { samples, index, after, now } = split(route, day)
  const points = samples.map((s) => s.p)
  return {
    before: points.slice(0, index),
    after: points.slice(after),
    now,
    cut: index,
    points,
  }
}

function parked(
  id: string,
  day: number,
  project: Projection,
  relative: Relative,
) {
  const parent = parentOf(id)
  const p = position(id, day)
  return parent ? relative(p, day, parent) : project(p)
}

// カメラごとに保持し、航路のサンプルが破棄されたら投影結果も解放する。
export type FlightProjectionCache = WeakMap<Sample[], Point[]>

function projected(
  route: Route,
  day: number,
  project: Projection,
  relative: Relative,
  cache?: FlightProjectionCache,
) {
  const { samples, host, index, after, time, now } = split(route, day)
  // 衛星間の航路は親天体と一緒に動く。惑星間でも現在位置は毎回挿入する。
  if (cache && !host) {
    let fixed = cache.get(samples)
    if (!fixed) {
      fixed = samples.map((s) => project(s.p))
      cache.set(samples, fixed)
    }
    const points =
      after === index ? fixed.toSpliced(index, 0, project(now)) : fixed
    return { points, index }
  }
  const points = samples.map((s) =>
    host ? relative(s.p, s.day, host, s.origin) : project(s.p),
  )
  if (after === index)
    points.splice(index, 0, host ? relative(now, time, host) : project(now))
  return { points, index }
}

/** Auto-fit and drawing share all timestamps and the same parent-rest transform. */
export function projectedPath(
  route: Route,
  project: Projection,
  relative: Relative,
  day = route.depart,
): Point[] {
  const { points } = projected(route, day, project, relative)
  if (day < route.depart)
    points.push(parked(route.from, day, project, relative))
  return points
}

// Clip in viewport coordinates before passing very long segments to Canvas.
// Most segments are wholly inside or outside the viewport; clip only crossings.
function stroke(
  c: CanvasRenderingContext2D,
  points: Point[],
  start: number,
  end: number,
  color: string,
  width: number,
  view: { width: number; height: number },
) {
  if (end <= start) return
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  const left = -10,
    top = -10,
    right = view.width + 10,
    bottom = view.height + 10
  let connected = false
  for (let i = start; i < end; i++) {
    const [x, y] = points[i],
      [u, v] = points[i + 1]
    if (
      (x < left && u < left) ||
      (x > right && u > right) ||
      (y < top && v < top) ||
      (y > bottom && v > bottom)
    ) {
      connected = false
      continue
    }
    const dx = u - x,
      dy = v - y
    let a = 0,
      b = 1
    if (x < left) a = (left - x) / dx
    else if (x > right) a = (right - x) / dx
    if (y < top) a = Math.max(a, (top - y) / dy)
    else if (y > bottom) a = Math.max(a, (bottom - y) / dy)
    if (u < left) b = (left - x) / dx
    else if (u > right) b = (right - x) / dx
    if (v < top) b = Math.min(b, (top - y) / dy)
    else if (v > bottom) b = Math.min(b, (bottom - y) / dy)
    if (b < a) {
      connected = false
      continue
    }
    if (!connected) c.moveTo(x + a * dx, y + a * dy)
    c.lineTo(x + b * dx, y + b * dy)
    connected = b === 1
  }
  c.stroke()
}
export function routes(
  c: CanvasRenderingContext2D,
  w: World,
  tracked: string,
  hover: string,
  project: Projection,
  relative: Relative,
  visible: boolean,
  day = w.day,
  cache?: FlightProjectionCache,
  trade = false,
) {
  const markers: {
    x: number
    y: number
    id: string
    r: number
    draw: () => void
  }[] = []
  const ships = Object.values(w.ships).filter(
    (s) =>
      s.id === tracked || (visible && s.route && s.route.from !== s.route.to),
  )
  ships.sort((a, b) => Number(a.id === tracked) - Number(b.id === tracked))
  // 要素の寸法を読むとレイアウト計算が走る。1回の描画で1度だけ読む。
  const view = { width: c.canvas.clientWidth, height: c.canvas.clientHeight }
  c.save()
  c.setLineDash([])
  for (const ship of ships) {
    const id = ship.id,
      r = ship.route,
      focus = tracked === id,
      hot = hover === id
    const color = w.factions[ship.ownerId].color
    const pending = r && day < r.depart
    let x: number,
      y: number,
      heading = 0
    if (r) {
      const { points, index } = projected(r, day, project, relative, cache)
      const here = points[index]
      const first = points[Math.max(0, index - 1)],
        last = points[Math.min(points.length - 1, index + 1)]
      heading = Math.atan2(last[1] - first[1], last[0] - first[0])
      ;[x, y] = pending ? parked(r.from, day, project, relative) : here
      c.globalAlpha = focus || hot ? 1 : tracked ? 0.28 : pending ? 0.35 : 0.9
      const width =
        trade && ship.freighter
          ? 1 + Math.min(1, loadRatio(ship.freighter, ship.freighter)) * 3
          : 2
      if (focus) stroke(c, points, 0, points.length - 1, '#030c1e', 6, view)
      stroke(c, points, 0, index, color, focus ? 3.4 : width, view)
      // Starting a dash pattern at a moving ship shifts every dash on every
      // frame. A dim continuous course remains stable through pan and zoom.
      const opacity = c.globalAlpha
      c.globalAlpha = opacity * (focus || hot ? 0.58 : 0.48)
      stroke(
        c,
        points,
        index,
        points.length - 1,
        color,
        focus ? 1.8 : width * 0.575,
        view,
      )
      c.globalAlpha = opacity
      if (focus || hot) {
        const end = points[points.length - 1]
        c.beginPath()
        c.arc(...end, 6, 0, 2 * Math.PI)
        c.strokeStyle = color
        c.lineWidth = 2
        c.stroke()
        c.font = '13px sans-serif'
        c.textAlign = 'center'
        c.fillStyle = '#fff'
        c.shadowBlur = 5
        c.shadowColor = '#000'
        c.fillText(names[r.to] + ' 到着点', end[0], end[1] - 12)
        c.shadowBlur = 0
      }
      if (pending && !focus && !hot) continue
    } else [x, y] = parked(ship.bodyId, day, project, relative)
    if (x < -20 || x > view.width + 20 || y < -20 || y > view.height + 20)
      continue
    markers.push({
      id,
      x,
      y,
      r: focus ? 17 : 11,
      draw() {
        c.save()
        c.translate(x, y)
        c.fillStyle = '#041321'
        c.strokeStyle = color
        c.lineWidth = focus ? 2 : 1.3
        c.beginPath()
        c.arc(0, 0, focus ? 14 : 9, 0, 2 * Math.PI)
        c.fill()
        c.stroke()
        c.fillStyle = color
        if (!pending && r) {
          c.save()
          c.rotate(heading)
          c.scale(focus ? 1.5 : 1, focus ? 1.5 : 1)
          c.beginPath()
          c.moveTo(7, 0)
          c.lineTo(-5, -4.5)
          c.lineTo(-3, 0)
          c.lineTo(-5, 4.5)
          c.closePath()
          c.fill()
          c.restore()
        } else {
          c.fillRect(-4, -4, 8, 8)
        }
        if (hot || focus) {
          const label =
            ship.name +
            '  ' +
            (pending
              ? '出航待ち'
              : !r
                ? ship.travel
                  ? '滞在中'
                  : '封鎖中'
                : day >= r.arrive
                  ? '入港待ち'
                  : r.arrive - day <= 1
                    ? 'あと' + Math.ceil((r.arrive - day) * 24) + '時間'
                    : 'あと' + Math.ceil(r.arrive - day) + '日')
          c.font = 'bold 13px sans-serif'
          c.textAlign = 'center'
          c.textBaseline = 'middle'
          const width = c.measureText(label).width + 20
          const dx = Math.max(
            width / 2 + 5 - x,
            Math.min(0, view.width - 5 - x - width / 2),
          )
          const dy = y < 115 ? 41 : -41
          c.strokeStyle = color
          c.lineWidth = 1
          c.beginPath()
          c.moveTo(0, 14 * Math.sign(dy))
          c.lineTo(dx, dy)
          c.stroke()
          c.fillStyle = '#071422f7'
          c.beginPath()
          c.roundRect(dx - width / 2, dy - 13, width, 26, 5)
          c.fill()
          c.stroke()
          c.fillStyle = '#fff'
          c.fillText(label, dx, dy)
        }
        c.restore()
      },
    })
  }
  c.restore()
  return markers
}
