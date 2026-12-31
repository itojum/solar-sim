import * as jobFields from './workplaceColumns'
import { efficiencyGrade } from '../data/efficiency'
import type { liveWorld } from '../wasm/live'
import { START_DAY } from './core'
import { specialistShare } from './employment'
import { academic } from './labs'
import { operatorShare } from './occupations'
import { isService } from './services'
import { pantry } from './spoilage'
import type { Base, World } from './types'
import { operatingSites } from './workplaces'

function writeVacancies(rows: number[], b: Base) {
  let count = 0
  for (const { name, shop: x, gear, plot } of operatingSites(b)) {
    if (academic(name) || jobFields.state(x) === '閉鎖' || !jobFields.openings(x)) continue
    const level = jobFields.automation(gear?.levels) ?? 1
    const lots =
      plot && plot.item >= -1 && plot.lots.length >= 2 ? plot.lots : undefined
    // The base shares come from the occupation catalogue. The current
    // automation, scale and medical specialization are applied in Zig.
    rows.push(
      jobFields.openings(x)!,
      jobFields.workers(x) ?? 0,
      jobFields.trainedLimit(x) ?? Infinity,
      specialistShare(name),
      operatorShare(name, 1),
      level,
      efficiencyGrade(level),
      +!!x.manualShift,
      +isService(name),
      +(name === '商業・生活支援' || name === '情報通信'),
      name === '医療' ? (gear?.levels.medicine ?? 1) : 1,
      x.delinquent ?? 0,
      lots?.length ?? 0,
    )
    if (lots)
      for (const lot of lots)
        rows.push(
          lot.weight ?? lot.units,
          +!!lot.stopped,
          lot.employer?.delinquent ?? 0,
        )
    count++
  }
  return count
}

export function trainingMonth(
  live: ReturnType<typeof liveWorld>,
  w: World,
  sites: Base[],
  cycle: number,
): Set<Base> {
  const reviews = new Set<Base>()
  if (!sites.length) return reviews
  // Omit job details in months when there can be no graduates.
  const quarter = (w.day - START_DAY) % 90 === 0
  const rows = [w.day, START_DAY, cycle]
  const offsets: number[] = []
  for (const b of sites) {
    const k = rows.length
    offsets.push(k)
    const m = b.serviceMarket?.['教育・職業訓練']
    const a = b.academy
    rows.push(
      Number(b.id.slice(1)),
      b.founded,
      +!!b.blockade,
      b.damage,
      +(b.kind === 'colony'),
      +(b.status === 'stable'),
      +!!b.unmanned,
      b.stock.water,
      b.reserves.water,
      b.stock.energy,
      b.reserves.energy,
      b.stock.food,
      pantry(b),
      b.reserves.food,
      b.cycles?.oxygenCoverage ?? 1,
      +!!b.occupations,
      b.occupations?.coursePlaces ?? 0,
      m?.served ?? 0,
      m?.remoteIn ?? 0,
      m?.importedTraining ?? m?.remoteIn ?? 0,
      m?.quality ?? 1,
      b.labor?.force ?? 0,
      +!!b.openingContracts,
      0,
      0,
      0,
      0,
      b.labor?.unemployed ?? 0,
      0,
      a?.retraining ?? 0,
      a?.skilled ?? 0,
      a?.force ?? 0,
      a?.engineers ?? 0,
      a?.scientists ?? 0,
      0,
      0,
    )
    if (quarter && b.occupations && a && b.labor?.unemployed && b.businesses)
      rows[k + 23] = writeVacancies(rows, b)
  }
  const data = live.ledger(242, rows.length, (r) => r.set(rows))
  for (let i = 0; i < sites.length; i++) {
    const b = sites[i],
      k = offsets[i]
    if (data[k + 24]) reviews.add(b)
    if (b.occupations) {
      b.occupations.graduates = data[k + 25]
      b.occupations.coursePlaces = data[k + 16]
    }
    if (data[k + 26]) {
      const a = b.academy!
      a.retraining = data[k + 29]
      a.skilled = data[k + 30]
      a.engineers = data[k + 32]
    }
  }
  return reviews
}
