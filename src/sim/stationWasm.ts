import { efficiencyGrade } from '../data/efficiency'
import { resources as demand } from '../data/economy.json'
import { boost } from '../orbit/drive'
import type { liveWorld } from '../wasm/live'
import { resources, YEAR } from './core'
import { retail } from './cpi'
import { resettle } from './scheduleWasm'
import { plantSize } from './factories'
import { material, rations } from './materialId'
import { installedTech } from './methods'
import { directMigration } from './movementHistory'
import { residentBook } from './migrationWallets'
import { products } from './products'
import { escapeSpeed } from './shipCosts'
import type { Base, World } from './types'

const cargo = [5, material, rations]
const siteWords = 30
function writeStation(rows: number[], w: World, b: Base, sites: Base[]) {
  const f = w.factions[b.ownerId],
    t = f.tech,
    v = b.vintage
  const built = (x?: { units: number; built: number }) =>
    x?.units ? x.built : (v?.day ?? 0)
  const start = rows.length
  rows.push(
    sites.length,
    sites.indexOf(b),
    +(!!f.budget && !!b.cycles),
    f.budget?.reserves ?? 0,
    f.settlementBill ?? 0,
    boost[t.propulsion - 1].exhaust,
    t.energy ?? 1,
    t.life,
    t.shipbuilding ?? 1,
    t.navigation ?? 1,
    escapeSpeed(b.bodyId),
    efficiencyGrade(installedTech(b, 1, f).automation ?? 1),
    b.visitors ?? 0,
    b.growth,
    b.households?.basicScale ?? 1,
    b.industrialInputs?.food ?? 0,
    b.maintenance?.food ?? 0,
    b.cycles?.oxygenReserve ?? 0,
    +!!b.unmanned,
    b.industryProjects ?? 0,
    b.industry ?? -1,
    b.habitat?.level ?? 0,
    b.capacity,
    v?.day ?? 0,
    built(v?.industry),
    built(v?.dome),
    built(v?.housing),
    b.factories?.length ?? 0,
    b.facilities.length,
    -1,
    0,
    0,
  )
  for (const name of b.factories ?? []) {
    const x = b.businesses?.[name]
    rows.push(
      plantSize(name),
      x?.expansion ?? 0,
      x?.pit && !x.pit.pooled ? x.pit.units : 0,
      x?.rate ?? 1,
    )
  }
  for (const [i, e] of b.facilities.entries()) {
    const name = i === 5 ? '造船所' : e.type
    rows.push(e.level, built(v?.facilities[i]), b.businesses?.[name]?.rate ?? 1)
  }
  const depots = rows.length
  for (const p of sites) {
    rows.push(
      +(p.kind === 'city'),
      +!!p.ring,
      +!!p.blockade,
      +(p.status === 'abandoned'),
      +(p.status === 'evacuating'),
      +!!p.plant,
      +(p.bodyId === b.bodyId),
      p.population,
      p.damage,
    )
    for (const r of resources) rows.push(p.stock[r])
    for (const r of resources) rows.push(p.reserves[r])
    for (const i of cargo) rows.push(p.plant?.stock[i] ?? 0)
    for (const i of cargo)
      rows.push(p.plant?.salePrice?.[i] || p.plant?.price[i] || 0)
    for (const i of cargo) rows.push(p.enterpriseStock?.shipped[i] ?? 0)
    rows.push(+(p.kind === 'colony'), 0)
  }
  for (const p of sites) {
    if (p.kind !== 'colony') continue
    rows.push(
      p.unrest,
      p.maintenancePaid ?? 1,
      p.cycles?.oxygenCoverage ?? 1,
      +(p.status === 'stable'),
      p.stability ?? 0,
      +!!p.unmanned,
      p.facilities[2].level,
      p.habitat?.level ?? 0,
      p.facilities[3].level,
      p.facilities[1].level,
      p.foodDelta,
      p.energyDelta,
    )
    for (const r of resources) rows.push(p.balance[r])
    for (const r of resources) rows.push(p.maintenance?.[r] ?? 0)
  }
  const book = residentBook(w, sites)
  const offset = rows.length
  rows.length += book.words
  return { start, depots, b, sites, book, offset }
}

export function stationFerries(
  live: ReturnType<typeof liveWorld>,
  w: World,
  crew: number,
) {
  const batches: ReturnType<typeof writeStation>[] = []
  const owners = new Set<string>()
  const rows = [
    crew,
    demand.water.demand,
    demand.food.demand,
    retail[3],
    YEAR,
    ...cargo.map((i) => products[i].mass),
  ]
  function flush() {
    if (!batches.length) return
    const d = live.ledger(232, rows.length, (r) => {
      r.set(rows)
      for (const { book, offset } of batches) {
        r.fill(0, offset, offset + book.words)
        book.write(r, offset)
      }
    })
    const rotations: {
      b: Base
      home: Base
      leaving: number
      joining: number
    }[] = []
    for (const { start: k, depots, b, sites, book, offset } of batches) {
      if (d[k + 29] < 0) continue
      book.read(d, offset)
      const home = sites[d[k + 29]]
      const f = w.factions[b.ownerId]
      f.budget!.reserves = d[k + 3]
      f.settlementBill = d[k + 4]
      b.cycles!.oxygenReserve = d[k + 17]
      for (const [j, p] of sites.entries()) {
        const at = depots + j * siteWords
        for (let i = 0; i < resources.length; i++)
          p.stock[resources[i]] = d[at + 9 + i]
        if (p.plant) {
          p.plant.stock[rations] = d[at + 21]
          if (p === home || p === b) p.plant.stock[material] = d[at + 20]
          if (p === home) p.plant.stock[5] = d[at + 19]
        }
        if (p === home && p.enterpriseStock)
          for (const [i, item] of cargo.entries())
            p.enterpriseStock.shipped[item] = d[at + 25 + i]
      }
      rotations.push({ b, home, leaving: d[k + 30], joining: d[k + 31] })
    }
    // Finish reading the ledger before that machinery can reuse Wasm memory.
    const changed: Base[] = []
    for (const { b, home, leaving, joining } of rotations) {
      directMigration(w, b, home, leaving)
      directMigration(w, home, b, joining)
      changed.push(b,home)
    }
    resettle(live,w,changed)
    owners.clear()
    batches.length = 0
    rows.length = 8
  }
  const all = Object.values(w.bases)
  for (const b of all) {
    if (b.kind !== 'station') continue
    if (owners.has(b.ownerId)) flush()
    owners.add(b.ownerId)
    const local = all.filter(
      (p) => p.ownerId === b.ownerId && p.bodyId === b.bodyId,
    )
    // Only an evacuating origin can draw stores from another body.
    const sites = local.some((p) => p.status === 'evacuating')
      ? all.filter((p) => p.ownerId === b.ownerId)
      : local
    batches.push(writeStation(rows, w, b, sites))
  }
  flush()
}
