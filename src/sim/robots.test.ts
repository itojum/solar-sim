import { maxEfficiency } from '../data/efficiency'
import { describe, expect, it } from 'vitest'
import { createWorld, step } from './index'
import { staffingRatio } from './automation'
import { depreciate } from './capital'
import {
  installRobots,
  postsPerRobot,
  robotLimit,
  robotOrder,
  robotShare,
  robotWear,
} from './robots'
import { serviceWork } from './services'
import { recruit } from './labor'

function town() {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0
  const x = b.businesses!.農場
  b.equipment!.農場.levels.automation = 4
  Object.assign(x, {
    hours: 40,
    openings: 1000,
    workers: 800,
    arrears: 0,
    wage: 0.3,
  })
  delete x.robots
  return { w, b, x }
}

describe('robots', () => {
  it('orders only for unfilled posts, within what the installed generation can do', () => {
    const { b, x } = town()
    const wanted = robotOrder(b, '農場', x)
    expect(wanted).toBeCloseTo(200 / postsPerRobot / 24)
    x.workers = 1000
    expect(robotOrder(b, '農場', x)).toBe(0)
    x.workers = 800
    b.equipment!.農場.levels.automation = 1
    expect(robotOrder(b, '農場', x)).toBe(0)
  })

  it('never staffs a line below the next generation', () => {
    for (let level = 2; level < maxEfficiency; level++) {
      const left =
        staffingRatio('農場', level) * (1 - robotLimit('農場', level))
      expect(left).toBeLessThan(staffingRatio('農場', level))
      expect(left).toBeGreaterThan(staffingRatio('農場', level + 1))
    }
    expect(robotLimit('農場', maxEfficiency)).toBe(0)
    const { b, x } = town()
    installRobots(x, 1e9, 1)
    expect(robotShare(b, '農場', x, 1000)).toBe(robotLimit('農場', 4))
    // Surplus cells are not replaced as they wear out.
    expect(robotOrder(b, '農場', x)).toBe(0)
  })

  it('lets each remaining service worker handle the visits robots took over', () => {
    const { b } = town()
    const name = '商業・生活支援'
    const output = () => serviceWork(b, name, 0.2, 40).output
    const before = output()
    b.businesses![name].robots = { units: 1, value: 1, share: 0.2 }
    expect(output()).toBeCloseTo(before / 0.8)
  })

  it('cuts posts by the work the robots cover and keeps the share stable', () => {
    const { b, x } = town()
    recruit(b, 4)
    // Shorter shifts need more people for the same work.
    const posts = (x.jobs! * x.hours!) / 40
    installRobots(x, (0.05 * posts) / postsPerRobot, 1)
    for (let n = 0; n < 2; n++) {
      recruit(b, 4)
      expect((x.jobs! * x.hours!) / 40 / posts).toBeCloseTo(0.95, 3)
    }
  })

  it('wears out in service and is written off when the firm closes', () => {
    const { b, x } = town()
    depreciate(b)
    installRobots(x, 100, 3400)
    const wear = 1 + Math.max(0, 1 - (b.maintenancePaid ?? 1)) * 2
    depreciate(b)
    expect(x.robots!.units).toBeCloseTo(100 * (1 - robotWear * wear))
    expect(x.robots!.value).toBeCloseTo(3400 * (1 - robotWear * wear))
    x.state = '閉鎖'
    depreciate(b)
    expect(x.robots).toBeUndefined()
  })
})
