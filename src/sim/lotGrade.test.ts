import { expect, it } from 'vitest'
import { marketEngine } from '../test/wasm'
import type { Plant } from './accounts'
import { applyGrades, gradeWords, prepareGrades } from './lotGrade'
import type { ProductionLine } from './products'
import { produceGrade } from './quality'
import type { Base, Business, Faction } from './types'
import { firstPlant, methodGroups, names } from './workplaceCatalog'

it('grades every equipment generation in one market run exactly like TS, including damaged and blended lots', () => {
  const { production } = marketEngine()
  const b = {
    damage: 0.17,
    maintenancePaid: 0.72,
    households: { spillover: 0.23 },
  } as Base
  // 10 automation levels × 5 generations × 5 generations, plus a market
  // without equipment. The engine supplies the actual volume and spoilage.
  const areas = 251
  production.begin(areas, areas, areas * gradeWords)
  const markets = Array.from({ length: areas }, (_, index) => {
    const block = production.area(index)
    const { production: r, demand, costs, clearing } = block
    clearing!.values[0] = 1
    clearing!.values[2] = -1
    clearing!.sections[0] = gradeWords
    block.params[2] = 1
    block.prices.base.fill(1)
    demand.baseline.fill(2)
    demand.observed.fill(2)
    demand.months.fill(2)
    r.stock.fill(1)
    r.decay.fill(0.05)
    r.throughputBase.fill(10)
    for (const row of [
      r.price,
      r.previousCost,
      r.exFreight,
      r.rate,
      r.clusterFactor,
      r.setup,
      costs.price,
      costs.digging,
      costs.level,
      costs.grade,
    ])
      row.fill(1)
    costs.enabled.fill(1, 15)
    costs.damage.fill(b.damage)
    costs.maintenancePaid.fill(b.maintenancePaid!)
    const p = {
      stock: Array.from(r.stock),
      quality: index ? Array(40).fill(1.17) : undefined,
      glassBoards: index % 2 === 1,
    } as Plant
    const lines: ProductionLine[] = []
    for (let i = 15; i < 40; i++) {
      const n = index - 1
      const levels = { automation: (n % 10) + 1 } as Faction['tech']
      const fields = methodGroups(names[i - firstPlant])
      if (fields.length > 1) levels[fields[0]] = (Math.floor(n / 10) % 5) + 1
      if (fields.length > 2) levels[fields[1]] = Math.floor(n / 50) + 1
      lines[i] = {
        gear: index ? { levels, reason: '', samples: 0, head: 0 } : undefined,
        shop: { expansion: 0.67 } as Business,
        recipe: [],
      }
    }
    const data = production.allocate(gradeWords)
    prepareGrades(b, p, lines, costs.enabled, data)
    return { data, p, r, lines }
  })

  production.run()
  expect(production.runs).toBe(1)
  for (const { data, p, r, lines } of markets) {
    expect(data[0]).toBe(25)
    const reference = structuredClone(p)
    for (let i = 15; i < 40; i++)
      produceGrade(
        b,
        reference,
        i,
        r.made[i],
        lines[i],
        p.stock[i] - r.spoiled[i],
      )
    applyGrades(p, data)
    expect(p).toEqual(reference)
  }
})

it('overwrites a previous premium only for made lots when the buffer is reused', () => {
  const data = new Float64Array(gradeWords).fill(NaN)
  data.set([1, 1, 15, 1, 1.1])
  const p = {
    stock: Array(40).fill(2),
    quality: Array(40).fill(1.2),
    outputGrade: Array(40).fill(1.4),
  } as Plant
  applyGrades(p, data)
  expect(p.quality!.slice(15, 17)).toEqual([1.1, 1.2])
  expect(p.outputGrade!.slice(15, 17)).toEqual([1, 1.4])
  const idle = { stock: Array(40).fill(0) } as Plant
  data[0] = 0
  applyGrades(idle, data)
  expect(idle.outputGrade).toBeUndefined()
  expect(idle.quality).toBeUndefined()
})
