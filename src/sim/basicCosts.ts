import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import data from '../data/economy.json'
import { efficiencyGrade } from '../data/efficiency'
import { basicName } from './basicCatalog'
import { bodies } from './core'
import { payrollBase, refining } from './costing'
import { localTech } from './localTech'
import { diggingAt } from './ore'
import { products } from './products'
import type { Base, World } from './types'
import { toolOutput } from './workstations'

const site = 18,
  line = 12

// One catalogue per month. Metal uses posted prices and can inherit old
// direct freight. Utilities and food use the delivered cost of inventory.
export function basicCosts(
  w: World,
  sites: Base[],
  live?: ReturnType<typeof liveWorld>,
) {
  const rows: number[] = [],
    offsets: number[] = []
  if (sites.length) {
    rows.push(data.resources.food.output)
    for (const [, amount] of refining) rows.push(amount)
    for (let i = 0; i < 5; i++) {
      const item = products[i]
      rows.push(item.price, +item.hazard, item.spoilage)
    }
  }
  for (const b of sites) {
    const p = b.plant!,
      u = p.unitCost,
      freight = p.embeddedFreight
    const g = b.grid,
      c = b.cycles
    const levels = localTech(b, w.factions[b.ownerId])
    const price = live?.state.address(p.price),
      unit = live?.state.address(u),
      embedded = live?.state.address(freight)
    if (price && unit && embedded) rows.push(price, unit, embedded)
    else {
      rows.push(0)
      for (const [i] of refining)
        rows.push(
          p.price[i] ?? products[i].price,
          freight?.[i] ?? p.stockFreight?.[i] ?? 0,
        )
      rows.push(
        u?.[0] ?? 1,
        u?.[2] ?? 0.55,
        u?.[4] ?? 2.2,
        u?.[20] ?? 4,
        u?.[39] ?? 65,
        freight?.[0] ?? 0,
        freight?.[2] ?? 0,
        freight?.[4] ?? 0,
        freight?.[20] ?? 0,
        freight?.[39] ?? 0,
      )
    }
    offsets.push(rows.length + site)
    rows.push(
      +!!b.unmanned,
      b.damage,
      b.maintenancePaid ?? 1,
      b.stock.energy,
      b.population,
      b.industry ?? -1,
    )
    rows.push(
      g?.solar ?? 0,
      g?.firm ?? 0,
      g?.fuel ?? 0,
      g?.feed ?? 0,
      g?.reactor ?? 0,
      c?.waterPower ?? 0,
      c?.farmWater ?? 0,
      c?.farmPower ?? 0,
      c?.recoveredNutrients ?? 0,
      c?.fertilizer ?? 0,
      c?.fuelWater ?? 0,
      c?.fuelPower ?? 0,
    )
    for (let i = 0; i < 5; i++) {
      const name = basicName(b, i)!
      const gear = b.equipment?.[name],
        tools = jobFields.toolLevel(gear),
        x = b.businesses?.[name]
      rows.push(
        diggingAt(b, i),
        b.facilities[i]?.level ?? 1,
        efficiencyGrade(jobFields.automation(gear?.levels) ?? jobFields.automation(levels) ?? 1),
        bodies[b.bodyId]?.yield[i] ?? 1,
        +(jobFields.payroll(x) !== undefined),
        jobFields.payroll(x) ?? 0,
        payrollBase(name),
        name === '農場' || tools == null ? 1 : toolOutput[tools],
        x?.expansion ?? 0,
        x?.pit && !x.pit.pooled ? x.pit.units : 0,
        x?.rate ?? 0,
        p.made[i],
      )
    }
  }
  function post(out: Float64Array) {
    for (const [j, b] of sites.entries()) {
      const p = b.plant!
      let k = offsets[j]
      for (let i = 0; i < 5; i++, k += line) {
        p.productionCost![i] = out[k]
        p.productionFreight![i] = out[k + 1]
        if (out[k + 2]) (p.lastBasicCost ??= [0, 0, 0, 0, 0])[i] = out[k + 2]
      }
    }
  }
  return { rows, post }
}
