import { exportShop } from './branchLedger'
import { exportBank, exportOrder } from './loanLedger'
import { exportPopulation } from './populationColumns'
import { exportPlant } from './productionTable'
import { exportShips } from './shipColumns'
import { exportEquipment } from './workplaceColumns'
import type { Base, Faction, World } from './types'

// Keep the simulation's identities and order. A record without bound rows
// can pass through unchanged until the caller serializes or clones it.
function expand<T>(items: Record<string, T>, restore: (item: T) => T) {
  let copy: typeof items | undefined
  for (const key in items) {
    const item = items[key]
    const saved = restore(item)
    if (saved === item) continue
    copy ??= { ...items }
    copy[key] = saved
  }
  return copy ?? items
}

function exportBase(base: Base) {
  const plant = base.plant?.inputs instanceof Float64Array
    ? exportPlant(base.plant) : base.plant
  const equipment = base.equipment && expand(base.equipment, exportEquipment)
  const shops = base.businesses && expand(base.businesses, exportShop)
  const population = exportPopulation(base)
  if (plant === base.plant && equipment === base.equipment && shops === base.businesses)
    return population
  // Population may have already allocated the only copy we need.
  const saved = population === base ? { ...base } : population
  if (plant !== base.plant) saved.plant = plant
  if (equipment !== base.equipment) saved.equipment = equipment
  if (shops !== base.businesses) saved.businesses = shops
  return saved
}

function exportFaction(f: Faction) {
  const history = f.tradeWindow
  const packed = history?.some((row) => row.made instanceof Float64Array)
  if (!f.bank && !packed) return f
  const saved = { ...f }
  if (f.bank) saved.bank = exportBank(f.bank)
  if (packed && history) {
    saved.tradeWindow = history.map((row) => ({
      ...row,
      incoming: Array.from(row.incoming),
      made: Array.from(row.made),
      used: Array.from(row.used),
    }))
  }
  return saved
}

// Save, analysis and the benchmark share this single publication boundary.
// It does not commit pending worker results or detach any active column.
export function exportWorld(world: World): World {
  const saved = {
    ...world,
    bases: expand(world.bases, exportBase),
    factions: expand(world.factions, exportFaction),
  }
  if (world.ships) saved.ships = exportShips(world.ships)
  if (world.agreements) saved.agreements = expand(world.agreements, exportOrder)
  return saved
}
