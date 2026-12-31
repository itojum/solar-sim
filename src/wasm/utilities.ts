import { resources as needs } from '../data/economy.json'
import { rations } from '../sim/materialId'
import { usage } from '../sim/households'
import { refiningInput } from '../sim/industry'
import { mixProduction } from '../sim/costing'
import { localShelfLife } from '../sim/spoilage'
import { observingLosses, allocateLosses } from '../sim/shortageDeaths'
import { reactorFuel } from '../sim/grid'
import { moons } from '../data/moons'
import { conditions } from '../sim/environment'
import { orbitalCrew } from '../sim/orbitalService'
import { satelliteHazards } from '../sim/satellites'
import type { Base } from '../sim/types'
import { bodyIndex } from './navigation'

const names = [
  '',
  '真空',
  '吹雪',
  '暴風雨',
  '雪',
  '雨',
  '曇り',
  '晴れ',
  '快晴',
  '真空・昼',
  '真空・夜',
  '窒素の霜',
  '薄いもや',
  '砂嵐',
  '砂塵',
  '晴天',
  '酸性雨',
  '濃霧',
  'メタンの雨',
  '有機物のもや',
  '窒素の間欠泉',
  '溶岩流',
  '火山噴煙',
  '放射線嵐',
  '氷の噴泉',
  'オーロラ',
  '氷原・昼',
  '氷原・夜',
  '弱い雨',
]
const profiles: Record<string, number> = {
  earth: 1,
  moon: 2,
  mercury: 3,
  pluto: 4,
  mars: 5,
  venus: 6,
  hyperion: 8,
  titan: 9,
  triton: 10,
  umbriel: 11,
  rhea: 11,
  amalthea: 12,
  io: 13,
  europa: 14,
  enceladus: 15,
  titania: 16,
  oberon: 16,
  ganymede: 17,
}
export type UtilityAPI = {
  utilityRows(): number
  utilities(day: number, count: number, days: number): number
}
const goods = ['water', 'metal', 'energy', 'food', 'fuel'] as const
type UtilityState = {
  resources(goods: Base['stock']): number
  address(row: ArrayLike<number>): number
}
const width = 135,
  resultWidth = 76

// Weather and grid demand use the same start-of-day inventory. For a
// still valid operating plan the worker consumes only the weather result.
const instances = new WeakMap<UtilityAPI, ReturnType<typeof utilityBatch>>()
export function dailyBatch(world?: {
  state?: UtilityState
  utilities: { memory: WebAssembly.Memory; api: UtilityAPI }
}) {
  if (!world) return
  const { memory, api } = world.utilities
  let batch = instances.get(api)
  if (!batch)
    instances.set(api, (batch = utilityBatch(memory, api, world.state)))
  return batch
}
function utilityBatch(
  memory: WebAssembly.Memory,
  api: UtilityAPI,
  state?: UtilityState,
) {
  let input = new Float64Array(memory.buffer, api.utilityRows(), 256 * width)
  let out: Float64Array | undefined
  let index = 0,
    site = 0
  let blocks = 0
  function put(
    b: Base,
    k: number,
    day: number,
    attacked: boolean,
    resident?: UtilityState,
  ) {
    const w = b.weather,
      id = b.bodyId,
      sat = moons[id],
      g = b.grid,
      c = b.climate
    const hazard = satelliteHazards[id]?.disturbance
    const abandoned = b.status === 'abandoned'
    const colony = b.kind === 'colony'
    input[k++] = b.kind === 'station' || b.ring ? 0 : (profiles[id] ?? 7)
    input[k++] = b.climateSeed
    input[k++] = w.lat
    input[k++] = w.lon
    input[k++] = w.cloud
    input[k++] = w.temp
    input[k++] = w.daylight ?? -1
    input[k++] = b.habitat?.level ?? 0
    input[k++] = b.cooling
    input[k++] = sat?.period ?? 0
    input[k++] = sat?.temp ?? 0
    input[k++] = hazard?.[1] ?? -1
    input[k++] = hazard?.[2] ?? 0
    input[k++] = c?.warming ?? -1
    input[k++] = g?.au ?? 1
    input[k++] = c?.water ?? 0
    input[k++] = c?.oxygen ?? 0
    input[k++] = c?.nitrogen ?? 0
    input[k++] = b.works?.localControl ?? 0
    input[k++] = b.unmanned
      ? 0
      : colony && (abandoned || b.population < 1)
        ? 2
        : abandoned
          ? 1
          : 0
    input[k++] = conditions[id]?.exposure ?? 0
    input[k++] = b.blockade
      ? 0
      : (b.maintenancePaid ?? 1) *
        (b.repairs ? b.repairs.used / b.repairs.due : 1)
    input[k++] = +colony
    input[k++] = b.damage
    input[k++] = b.normalEnergy
    input[k++] = b.normalFood
    input[k++] = b.normalProduction
    input[k++] = b.localLimits?.food ?? Infinity
    input[k++] = b.localLimits?.energy ?? Infinity
    if (abandoned) {
      input[k] = -1
      input[k + 28 + 69] = 0
      input[k + 28 + 70] = 0
      return
    }
    if (!g) {
      input.fill(0, k, k + 28)
      input[k] = -1
      input[k + 1] = +(b.kind === 'city')
      input[k + 26] = b.cycles?.waterPower ?? 0
      input[k + 25] = b.cycles?.extracted ?? 0
      k += 28
    } else {
      input[k++] = bodyIndex(id)
      input[k++] = +(b.kind === 'city')
      input[k++] = +!!g.orbit
      input[k++] = g.tech
      input[k++] = g.lastDistance
      input[k++] = g.eclipse
      input[k++] = b.works?.orbitalMW ?? 0
      input[k++] = orbitalCrew(b) ? b.orbitalLink!.mw : 0
      k += 4 // Dispatch uses the same opening stock as the household shift.
      input[k++] = g.nuclear
      input[k++] = g.temperature
      input[k++] = g.area
      input[k++] = g.emissivity
      input[k++] = g.maintenance
      k++
      input[k++] = g.charge
      input[k++] = g.capacity
      input[k++] = g.inputMW
      input[k++] = g.outputMW
      input[k++] = g.efficiency
      input[k++] = g.cooling
      input[k++] = b.industrialInputs?.energy ?? 0
      input[k++] = b.cycles?.extracted ?? 0
      input[k++] = b.cycles?.waterPower ?? 0
      k++
    }
    const st = b.stock,
      v = b.balance,
      cap = b.reserves,
      cost = b.industrialInputs,
      cycle = b.cycles,
      d = b.demography
    const stock = resident?.resources(st) ?? 0
    const reserve = resident?.resources(cap) ?? 0
    const balance = resident?.resources(v) ?? 0
    for (let j = 0; j < 5; j++) {
      const name = goods[j]
      if (!stock) input[k + j] = st[name]
      if (!reserve) input[k + j + 5] = cap[name]
      if (!balance) input[k + j + 10] = v[name]
      input[k + j + 15] = cost?.[name] ?? 0
      input[k + j + 20] = +!!b.plant?.halted?.[j]
    }
    k += 25
    const scale = Math.max(0.02, b.population / 1000)
    input[k++] = b.unmanned ? 9 : needs.water.demand * scale * usage(b, 0)
    input[k++] = needs.energy.demand * scale * usage(b, 2)
    input[k++] = needs.food.demand * scale * usage(b, 3)
    input[k++] = needs.fuel.demand * scale * usage(b, 4)
    input[k++] = refiningInput(b)
    input[k++] = b.plant?.inputs[3] ?? 0
    const warehouse = b.plant ? (resident?.address(b.plant.stock) ?? 0) : 0
    if (!warehouse) input[k] = b.plant?.stock[rations] ?? 0
    k++
    input[k++] = localShelfLife(b)
    input[k++] =
      b.meter &&
      b.localLimits &&
      b.kind === 'city' &&
      id === 'earth' &&
      !b.unmanned
        ? (b.labor?.growers ?? 0) * ((1.5 * needs.food.demand) / 1000)
        : 0
    input[k++] = b.deposit?.remaining ?? -1
    input[k++] = +!!b.unmanned
    input[k++] = b.population
    input[k++] = b.basicCoverage ?? -1
    input[k++] = b.growth
    input[k++] = d?.dailyBirth ?? 0
    input[k++] = d?.dailyDeath ?? 0
    input[k++] = d?.dailyWar ?? 0
    input[k++] = +!!cycle
    input[k++] = cycle?.oxygenCoverage ?? 1
    input[k++] = cycle?.waterRecovery ?? 0
    input[k++] = cycle?.farmPower ?? 0
    input[k++] = cycle?.recoveredNutrients ?? 0
    input[k++] = cycle?.farmWater ?? 0
    input[k++] = cycle?.fuel ?? 0
    input[k++] = cycle?.fuelPower ?? 0
    input[k++] = cycle?.fuelWater ?? 0
    const plan = b.operationBatch
    const renew =
      !attacked &&
      !b.orbitalLink?.crew &&
      !b.blockade &&
      (!colony || b.status === 'stable') &&
      (cycle?.oxygenCoverage ?? 1) >= 1
    input[k++] = +renew
    input[k++] =
      renew && plan && day === plan.next && b.population === plan.population
        ? plan.until
        : -1
    input[k++] = plan?.daylight ?? -1
    input[k++] = plan?.light ?? 0
    input[k++] = plan?.energy ?? 0
    input[k++] = plan?.food ?? 0
    input[k++] = plan?.waterDemand ?? 0
    input[k++] = plan?.powerDemand ?? 0
    input[k++] = plan?.foodDemand ?? 0
    input[k++] = plan?.fuelDemand ?? 0
    input[k++] = g?.feed ?? 0
    input[k++] = g?.fuel ?? 0
    input[k++] = g ? reactorFuel(b, g) : 0
    input[k++] = cycle?.recycled ?? 0
    input[k++] = cycle?.waterInput ?? 0
    input[k++] = cycle?.powerInput ?? 0
    input[k++] = cycle?.load ?? 1
    input[k++] = day - (b.settledAt ?? b.founded)
    input[k++] = 1
    input[k++] = stock
    input[k++] = reserve
    input[k++] = balance
    input[k + 4] = warehouse
    if (plan) {
      input[k++] = plan.water
      input[k++] = plan.power
      input[k++] = plan.fuel
      input[k] = plan.meals
    }
  }
  return {
    get blocks() {
      return blocks
    },
    prepare(
      bases: readonly Base[],
      i: number,
      day: number,
      wars?: readonly { targetId: string }[],
    ) {
      site = i % 256
      index = site * resultWidth
      if (index !== 0) return
      if (input.buffer !== memory.buffer)
        input = new Float64Array(memory.buffer, api.utilityRows(), 256 * width)
      const count = Math.min(bases.length - i, 256)
      for (let j = 0; j < count; j++)
        put(
          bases[i + j],
          j * width,
          day,
          !!wars?.length && wars.some((t) => t.targetId === bases[i + j].id),
          state,
        )
      const ptr = api.utilities(day, count, 1)
      if (!ptr) throw Error('気象・電力の計算が失敗しました')
      if (out?.buffer !== memory.buffer)
        out = new Float64Array(memory.buffer, ptr, 960 * resultWidth)
      blocks++
    },
    // Between scheduled deliveries, no other city can change a store
    // during calibration. All shifts run in Zig before accounts are posted.
    rehearse(bases: Base[], first: number, days: number) {
      if (!(Number.isInteger(days) && days >= 1 && days <= 30))
        throw Error('初期決算の日数が不正です')
      const cap = Math.min(256, Math.floor(960 / days))
      if (input.buffer !== memory.buffer)
        input = new Float64Array(memory.buffer, api.utilityRows(), 256 * width)
      for (let i = 0; i < bases.length; i += cap) {
        const n = Math.min(cap, bases.length - i)
        for (let j = 0; j < n; j++) put(bases[i + j], j * width, first, false)
        const ptr = api.utilities(first, n, days)
        if (!ptr) throw Error('初期決算の計算が失敗しました')
        if (out?.buffer !== memory.buffer)
          out = new Float64Array(memory.buffer, ptr, 960 * resultWidth)
        blocks++
        for (let t = 0; t < days; t++) {
          for (site = 0; site < n; site++) {
            index = (t * n + site) * resultWidth
            const b = bases[i + site],
              population = b.population
            this.apply(b, first + t)
            b.population = population
          }
        }
      }
    },
    weather(b: Base) {
      const w = b.weather,
        r = out!
      let k = index
      b.climateSeed = r[k++]
      w.cloud = r[k++]
      w.temp = r[k++]
      const daylight = r[k++]
      if (daylight >= 0) w.daylight = daylight
      w.precipitation = r[k++]
      const name = r[k++]
      if (name)
        w.name =
          name === 31 ? satelliteHazards[b.bodyId].disturbance![0] : names[name]
      b.damage = r[k++]
      b.energyDelta = r[k++]
      b.foodDelta = r[k++]
      b.production = r[k]
    },
    dispatch(b: Base) {
      const g = b.grid,
        r = out!
      if (!g) return
      let k = index + 10
      g.au = r[k++]
      g.lastDistance = r[k++]
      g.irradiation = r[k++]
      g.feed = r[k++]
      g.nuclear = r[k++]
      g.reactor = r[k++]
      g.fuel = r[k++]
      const saving = r[k++]
      if (saving) b.orbitalLink!.gridFuel += saving
      g.heatMW = r[k++]
      g.thermal = r[k++]
      g.solar = r[k++]
      g.firm = r[k++]
      g.load = r[k++]
      g.charge = r[k++]
      g.curtailed = r[k++]
      g.backup = r[k++]
      g.industrialLimit = r[k++]
      b.production = r[k++]
      b.energyDelta = r[k]
    },
    apply(b: Base, day: number) {
      this.weather(b)
      if (b.status === 'abandoned') {
        b.operationBatch = undefined
        return false
      }
      const r = out!,
        k = index + 29,
        start = site * width + 57
      // Resident stock is already committed. The shift input retains the
      // opening quantity for blending this production lot into inventory.
      const posted = input[start + 70] !== 0
      const reused = !!r[k + 44]
      if (reused) b.grid!.nuclear -= reactorFuel(b, b.grid!)
      else this.dispatch(b)
      const m = b.meter
      for (let j = 0; j < 5; j++) {
        const name = goods[j]
        if (m) {
          const made = r[k + 5 + j]
          if (made && b.plant)
            mixProduction(
              b.plant,
              j,
              posted ? input[start + j] : b.stock[name],
              made,
            )
          m.made[j] += made
          m.used[j] += r[k + 10 + j]
          m.inputs[j] += r[k + 15 + j]
        }
        if (!posted) b.stock[name] = r[k + j]
      }
      if (!b.unmanned) {
        b.population = r[k + 20]
        b.basicCoverage = r[k + 21]
        b.shortages += r[k + 22]
        const d = b.demography
        if (d) {
          d.births += d.dailyBirth
          d.deaths += r[k + 23]
          d.war += r[k + 24]
          d.crisis += r[k + 25]
          if (observingLosses)
            allocateLosses(
              observingLosses[b.kind],
              r[k + 23],
              r[k + 24],
              r[k + 25],
              r[k + 26],
              r[k + 27],
              r[k + 28],
              r[k + 29],
            )
        }
      }
      const c = b.cycles
      if (c && !reused) {
        c.waterInput = r[k + 30]
        c.powerInput = r[k + 31]
        c.recycled = r[k + 32]
        c.lostWater = r[k + 33]
        c.lostFood = r[k + 34]
        c.lostFuel = r[k + 35]
        c.load = r[k + 36]
      }
      if (b.unmanned && b.deposit) b.deposit.remaining = r[k + 37]
      if (r[k + 39] && !input[start + 77]) b.plant!.stock[rations] -= r[k + 39]
      if (m) {
        if (r[k + 38]) m.spoiled = (m.spoiled ?? 0) + r[k + 38]
        if (r[k + 39]) m.rations = (m.rations ?? 0) + r[k + 39]
        if (b.labor?.growers) m.homeFood = (m.homeFood ?? 0) + r[k + 40]
      }
      b.production = r[k + 41]
      b.energyDelta = r[k + 42]
      b.foodDelta = r[k + 43]
      if (r[k + 45] > day) {
        const next = reused
          ? b.operationBatch!
          : {
              until: r[k + 45],
              daylight: b.weather.daylight,
              light: r[index + 7],
              energy: b.energyDelta,
              food: b.foodDelta,
              waterDemand: input[start + 25],
              powerDemand: input[start + 26],
              foodDemand: input[start + 27],
              fuelDemand: input[start + 28],
              water: 0,
              power: 0,
              fuel: 0,
              meals: 0,
              population: 0,
              next: 0,
            }
        next.next = day + 1
        next.water = r[k + 0]
        next.power = r[k + 2]
        next.fuel = r[k + 4]
        next.meals = r[k + 3]
        next.population = b.population
        b.operationBatch = next
      } else b.operationBatch = undefined
      return !!r[k + 46]
    },
  }
}
