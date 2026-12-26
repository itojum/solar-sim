import { it, expect } from 'vitest'
import { flight, projectedPath, routes } from './flights'
import { plan, position, propagate, type Vec3 } from '../orbit'
import type { Point } from './projection'
import { createWorld } from '../sim'
import { launch } from '../sim/logistics'
const epoch = 9496.5

it('removes the parent’s orbital motion from each local sample, including fractional animation frames', () => {
  const r = plan('earth', 'moon', epoch, 5)!
  const day = r.depart + (r.arrive - r.depart) * 0.314159
  const earth = position('earth', day)
  const project = ([x, y]: Vec3): Point => [x - earth[0], y - earth[1]]
  const relative = (p: Vec3, t: number, host: string, ref?: Vec3): Point => {
    expect(host).toBe('earth')
    const a = position(host, t)
    if (ref) expect(ref).toEqual(a)
    return [p[0] - a[0], p[1] - a[1]]
  }
  const path = projectedPath(r, project, relative, day)
  expect(path[0]).toEqual([0, 0])
  const ship = propagate(r.r1, r.v1, day - r.depart)
  expect(path).toContainEqual(project(ship))
  const last = relative(position('moon', r.arrive), r.arrive, 'earth')
  expect(path.at(-1)![0]).toBeCloseTo(last[0], 10)
  expect(path.at(-1)![1]).toBeCloseTo(last[1], 10)
  expect(Math.max(...path.map((p) => Math.hypot(...p)))).toBeLessThan(0.003)
})
it('refines the fastest portion of a long transfer while preserving the exact arrival', () => {
  const r = plan('earth', 'pluto', epoch, 75)!
  const f = flight(r, r.depart + 0.2345)
  const end = position('pluto', r.arrive)
  for (const [axis, x] of f.points.at(-1)!.entries())
    expect(x).toBeCloseTo(end[axis], 7)
  expect(f.points.length).toBeGreaterThan(128)
  for (let i = 1; i < f.points.length; i++) {
    const a = f.points[i - 1],
      b = f.points[i]
    const chord = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    expect(chord / Math.hypot(...a)).toBeLessThanOrEqual(0.022001)
  }
})

it('keeps the remaining course continuous and faint as the ship moves between samples', () => {
  const w = createWorld(2026)
  const route = plan('earth', 'moon', w.day, 5)!
  launch(w, 'cargo', w.factions.f0, w.bases.b0, route)
  const project = ([x, y]: Vec3): Point => [300 + x * 100, 300 + y * 100]
  const strokes: { alpha: number; width: number }[] = []
  const context = {
    canvas: { clientWidth: 600, clientHeight: 600 },
    globalAlpha: 1,
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    setLineDash(pattern: number[]) {
      expect(pattern).toEqual([])
    },
    stroke() {
      strokes.push({ alpha: this.globalAlpha, width: this.lineWidth })
    },
  }
  for (const phase of [0.3, 0.41, 0.56]) {
    strokes.length = 0
    routes(
      context as unknown as CanvasRenderingContext2D,
      w,
      '',
      '',
      project,
      project,
      true,
      route.depart + (route.arrive - route.depart) * phase,
    )
    expect(strokes).toHaveLength(2)
    expect(strokes[1].alpha).toBeLessThan(strokes[0].alpha)
    expect(strokes[1].width).toBeLessThan(strokes[0].width)
  }
})

it.each(['mars', 'moon'])(
  'keeps the path and marker accurate across cached frames to %s',
  (to) => {
    const w = createWorld(2026)
    const route = plan('earth', to, w.day, to === 'moon' ? 5 : 75)!
    launch(w, 'cargo', w.factions.f0, w.bases.b0, route)
    const cache = new WeakMap()
    let calls = 0
    const project = ([x, y]: Vec3): Point => {
      calls++
      return [300 + x * 100, 300 + y * 100]
    }
    function draw(phase: number, cached: boolean) {
      calls = 0
      const lines: Point[] = []
      const context = {
        canvas: { clientWidth: 600, clientHeight: 600 },
        save() {},
        restore() {},
        beginPath() {},
        setLineDash() {},
        stroke() {},
        moveTo(...p: Point) {
          lines.push(p)
        },
        lineTo(...p: Point) {
          lines.push(p)
        },
      }
      const markers = routes(
        context as unknown as CanvasRenderingContext2D,
        w,
        '',
        '',
        project,
        project,
        true,
        route.depart + (route.arrive - route.depart) * phase,
        cached ? cache : undefined,
      )
      return { lines, positions: markers.map(({ x, y }) => [x, y]) }
    }
    for (const phase of [0, 0.314159, 0.43, 1, 0.5]) {
      const expected = draw(phase, false)
      expect(expected.lines.length).toBeGreaterThan(30)
      expect(draw(phase, true)).toEqual(expected)
      if (to === 'moon') expect(calls).toBeGreaterThan(30)
      else if (phase !== 0) expect(calls).toBeLessThanOrEqual(1)
    }
  },
)
