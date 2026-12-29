import type { liveWorld } from '../wasm/live'
import type { World, Base } from './types'
import { bodies, resources, empty } from './core'
import data from '../data/economy.json'
import { employmentProtected } from './employment'
import { resizeAcademy, workforce } from './labs'
import { workforceRow, postWorkforce } from './laborWasm'
import { planSupply } from './localSupply'
import { installedTech } from './methods'
import { refresh, populationConditions } from './economy'
import { populationRow, postPopulation } from './demography'
import {
  operatingUnits,
  installed,
  processYield,
  refiningInput,
} from './industry'
import { diggingAt } from './ore'
import { siteScale, basicRate } from './basicCatalog'
import { storeDays } from './spoilage'
import { usage } from './households'
import { miningDemand } from './mining'
import { newGrid, setGridOrbit } from './grid'

type Live = ReturnType<typeof liveWorld>
// Payroll already belongs to this closing. Only headcounts are adjusted
// here, before the next production plan samples staffing.
function reconcile(live: Live, active: Base[]) {
  const entries: (ReturnType<typeof workforceRow> & {
    b: Base
    size: number
    k: number
  })[] = []
  let words = 0
  for (const b of active) {
    b.operationBatch = undefined
    if (!b.labor || !b.businesses) continue
    const force = workforce(b)
    resizeAcademy(b, force)
    const { sites, rows } = workforceRow(b, force, employmentProtected(b))
    const size = 9 + 8 * sites.length
    entries.push({ b, rows, sites, size, k: words })
    words += 1 + size
  }
  if (!words) return
  const result = live.ledger(153, words, (d) => {
    for (const { rows, size, k } of entries) {
      d[k] = size
      d.set(rows, k + 1)
    }
  })
  for (const { b, rows, sites, k } of entries)
    postWorkforce(b, rows[0], sites, result.subarray(k + 1 + rows.length))
}

// Each schedule is followed by the population plan computed from the
// previous production period (before overwriting utilization or stores).
const schedule = 151,
  people = 79,
  line = 23
const stationYield = [0, 0, 1.3, 0.14, 0],
  ringYield = [0, 0, 1.15, 0.7, 0]
export function refreshMarkets(live: Live, w: World, active: Base[]) {
  reconcile(live, active)
  const result = live.ledger(152, active.length * (schedule + people), (d) => {
    let k = 0
    for (const b of active) {
      const f = w.factions[b.ownerId]
      planSupply(b, f, true)
      const c = b.cycles,
        farm = installedTech(b, 3, f)
      const city = b.kind === 'city',
        station = b.kind === 'station'
      const yieldByLine = station
        ? stationYield
        : b.ring
          ? ringYield
          : bodies[b.bodyId].yield
      const { limits, space, care, safety, attrition } = populationConditions(
        b,
        f,
      )
      if (!b.unmanned)
        d.set(populationRow(b, f, space, care, safety, attrition), k + schedule)
      const industry = operatingUnits(b, f)
      const power = installedTech(b, 2, f).energy ?? 1
      const p = b.plant!,
        deposit = b.deposit
      const grade = deposit
        ? deposit.remaining > 0 && deposit.method !== '撤退'
          ? deposit.grade * 1.95 * (deposit.method === '現地精錬' ? 1.12 : 1)
          : 0
        : 1
      const grid = (b.grid ??= newGrid(b, power))
      d.set(
        [
          b.population,
          +city,
          +station,
          +!!b.unmanned,
          industry,
          installed(b),
          power,
          farm.life,
          farm.terraform,
          b.damage,
          diggingAt(b, 1),
          refiningInput(b),
          +!!c?.ice,
          +(c?.farm !== '温室栽培'),
          +!!c?.electrolysis,
          +!!c,
          c ? c.fertilizer + (c.recoveredNutrients ?? 0) : 0,
          storeDays(b),
          b.energyDelta,
          b.foodDelta,
          0,
          0,
          0,
          grid.material,
          grid.charge,
          b.industry ?? 0,
          b.facilities[2]?.level ?? -1,
          grade,
        ],
        k,
      )
      let at = k + 28
      for (const [i, r] of resources.entries()) {
        const tech =
          r === 'water' || r === 'food'
            ? installedTech(b, i, f).life
            : r === 'metal'
              ? installedTech(b, 1, f).mining
              : r === 'energy'
                ? power
                : installedTech(b, 4, f).propulsion
        const setup = (i === 3 && c?.farmSetup) || (i === 4 && c?.fuelSetup)
        d.set(
          [
            data.resources[r].demand,
            r === 'food' || r === 'water' ? data.resources[r].output : 0,
            usage(b, i),
            miningDemand[r],
            tech,
            yieldByLine[i],
            processYield(b, f, r),
            siteScale(b, i),
            limits && (r === 'food' || r === 'water' || r === 'energy')
              ? limits[r]
              : Infinity,
            b.stock[r],
            p.inputs[i] ?? 0,
            p.forecast?.[i] ?? 0,
            p.productionCost?.[i] || 0,
            p.price[i],
            p.freight?.[i] ?? 0,
            basicRate(b, i),
            +!!setup,
            b.maintenance?.[r] ?? 0,
          ],
          at,
        )
        at += line
      }
      k += schedule + people
    }
  })
  let k = 0
  for (const b of active) {
    const p = b.plant!,
      c = b.cycles
    if (b.unmanned) b.growth = 0
    else postPopulation(b, result.subarray(k + schedule, k + schedule + 30))
    const costs = (b.industrialInputs ??= empty())
    let at = k + 28
    for (const r of resources) {
      const i = (at - k - 28) / line
      if (r === 'energy' || r === 'water' || r === 'fuel')
        costs[r] = result[at + 17]
      b.reserves[r] = result[at + 18]
      b.balance[r] = result[at + 19]
      if (p.available) p.available[i] = result[at + 20]
      if (p.plan) p.plan[i] = result[at + 21]
      const made = result[at + 22]
      if (p.halted) p.halted[i] = !(made > 0)
      if (c && r === 'water') c.extracted = made
      if (c && r === 'fuel') c.fuel = made
      if (r === 'food') b.normalFood = made
      if (r === 'energy') b.normalEnergy = made
      at += line
    }
    b.energyDelta = result[k + 18]
    b.foodDelta = result[k + 19]
    b.normalProduction = result[k + 20]
    b.production = result[k + 21]
    b.utilization = result[k + 22]
    const grid = b.grid!
    grid.tech = result[k + 6]
    grid.charge = result[k + 24]
    grid.capacity = result[at]
    grid.inputMW = result[at + 1]
    grid.outputMW = result[at + 2]
    grid.efficiency = result[at + 3]
    grid.temperature = result[at + 4]
    grid.emissivity = result[at + 5]
    grid.area = result[at + 6]
    grid.cooling = result[at + 7]
    setGridOrbit(b, grid)
    b.cooling = b.works?.localControl ?? 0
    k += schedule + people
  }
}

// Arrival changes labor supply before the next demographic plan reads
// unemployment. Keep each input view alive only until the next ledger.
export function resettle(live: Live, w: World, changed: Iterable<Base>) {
  const active: Base[] = []
  for (const b of changed) {
    if (!b.plant?.plan || b.status === 'abandoned' || b.status === 'evacuating')
      refresh(b, w.factions[b.ownerId])
    else if (!b.unmanned) active.push(b)
  }
  if (!active.length) return
  reconcile(live, active)
  const stride = people + 4 * resources.length
  const result = live.ledger(233, active.length * stride, (row) => {
    let i = 0
    for (const b of active) {
      const f = w.factions[b.ownerId]
      const { space, care, safety, attrition } = populationConditions(b, f)
      row.set(populationRow(b, f, space, care, safety, attrition), i)
      i += people
      for (const [j, r] of resources.entries()) {
        row[i++] = b.plant!.plan![j]
        row[i++] = data.resources[r].demand
        row[i++] = usage(b, j)
        row[i++] = b.industrialInputs?.[r] ?? 0
      }
    }
  })
  let i = 0
  for (const b of active) {
    postPopulation(b, result.subarray(i, i + 30))
    i += people
    for (const r of resources) {
      b.balance[r] = result[i]
      i += 4
    }
  }
}
