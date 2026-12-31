import * as jobFields from './workplaceColumns'
import { efficiencyGrade, matchingEfficiency } from '../data/efficiency'
import type { liveWorld } from '../wasm/live'
import { accounts, recordDefault } from './institutions'
import { localTech } from './localTech'
import { metrologySite } from './orbitalIndustry'
import { payOrbitService } from './orbitalOperator'
import { orbitalCrew } from './orbitalService'
import type { Base, World } from './types'
import { workplaces } from './workplaces'

type Live = ReturnType<typeof liveWorld>
type Region = {
  b: Base
  active: boolean
  shops: ReturnType<typeof workplaces>
  trial: ReturnType<typeof metrologySite>
}

const width = 56
const stride = 11
const roles = new Map([
  ['金融・保険', 1],
  ['商業・生活支援', 2],
  ['教育・職業訓練', 3],
  ['半導体工場', 4],
])

export function closeInstitutions(
  live: Live,
  w: World,
  bases: readonly Base[],
) {
  const regions: Region[] = []
  for (const b of bases) {
    if (!b.plant || !b.businesses) continue
    const active = !!(b.academy && b.population && b.status !== 'abandoned')
    const trial = b.orbitalLink?.crew ? metrologySite(w, b) : undefined
    if (!active && !trial) continue
    regions.push({ b, active, shops: workplaces(b.businesses), trial })
    // A merchant's dividend can finance the next region's repayment.
    // Apply it before reading that region's cash balances.
    if (
      trial?.d.rights &&
      Object.keys(trial.d.rights.shares).some((k) => k.startsWith('merchant/'))
    ) {
      post(live, w, regions)
      regions.length = 0
    }
  }
  if (regions.length) post(live, w, regions)
}

function post(live: Live, w: World, regions: Region[]) {
  let words = 1
  for (const r of regions) words += width + stride * r.shops.length
  const data = live.ledger(92, words, (row) => {
    row[0] = w.day
    let i = 1
    for (const { b, active, shops, trial } of regions) {
      const school = b.academy
      const a = active ? accounts(b) : undefined
      const f = w.factions[b.ownerId]
      const tech = localTech(b, f)
      const loan = a?.loan
      row[i] = shops.length
      row[i + 1] = Number(active)
      if (active && a && school) {
        row[i + 2] = a.risk
        row[i + 3] = Number(!!b.blockade)
        row[i + 4] = tech.weapons
        row[i + 5] = b.stock.energy
        row[i + 6] = b.reserves.energy
        row[i + 7] = Number(b.kind === 'colony')
        row[i + 8] = f.values.autonomy
        row[i + 9] = b.identity
        row[i + 10] = b.unrest
        row[i + 11] = tech.medicine
        row[i + 12] = jobFields.workers(b.businesses!.医療) ?? 0
        row[i + 13] = b.damage
        row[i + 14] = school.force
        row[i + 15] = school.engineers
        row[i + 16] = school.scientists
        row[i + 17] = school.skilled
        row[i + 18] = b.labor?.unemployed ?? 0
        row[i + 19] = b.labor?.reference ?? 0
        row[i + 20] = a.graduates
        row[i + 21] = a.tuition
        row[i + 22] = a.cohort?.people ?? -1
        row[i + 23] = a.cohort?.due ?? 0
        row[i + 24] = a.ai
        row[i + 26] = jobFields.workers(b.businesses!.情報通信) ?? 0
        row[i + 27] =
          jobFields.automation(tech) >= matchingEfficiency[3]
            ? efficiencyGrade(jobFields.automation(tech))
            : -1
        row[i + 28] = b.plant!.stock[24]
        row[i + 29] = Number(!!loan)
        row[i + 30] = loan?.balance ?? 0
        row[i + 31] = loan?.months ?? 0
        row[i + 32] = loan?.missed ?? 0
        row[i + 33] = row[i + 34] = -1
        row[i + 35] = a.defaults
        row[i + 36] = a.repaid
      }
      row[i + 43] = trial ? orbitalCrew(b) : 0
      if (trial) {
        const { d, p } = trial
        row[i + 44] = p.made[21]
        row[i + 45] = p.stock[21]
        row[i + 46] = d.stock.energy
        row[i + 47] = d.stock.metal
        row[i + 48] = p.price[21]
        row[i + 49] = p.price[2]
        row[i + 50] = p.price[1]
        row[i + 51] = p.quality?.[21] ?? 1
        row[i + 52] = p.outputGrade?.[21] ?? 1
      }
      let j = i + width
      for (let k = 0; k < shops.length; k++) {
        const { name, shop: x } = shops[k]
        if (loan) {
          if (name === loan.borrower) row[i + 33] = k
          if (name === loan.lender) row[i + 34] = k
        }
        row[j++] = roles.get(name) ?? 0
        row[j++] =
          jobFields.state(x) === '稼働'
            ? 1
            : jobFields.state(x) === '減産'
              ? 2
              : jobFields.state(x) === '閉鎖'
                ? 3
                : 0
        row[j++] = x.profit
        row[j++] = x.reserves
        row[j++] = x.arrears ?? 0
        row[j++] = x.subsidy ?? 0
        row[j++] = x.badDebt ?? -1
        row[j++] = x.capacity ?? 0
        row[j++] = x.losses
        row[j++] = jobFields.workers(x) ?? 0
        row[j++] = x.cost ?? 0
      }
      i = j
    }
  })
  let i = 1
  for (const region of regions) {
    applyRegion(w, region, data, i)
    i += width + stride * region.shops.length
  }
}

function applyRegion(
  w: World,
  { b, shops, trial, active }: Region,
  row: Float64Array,
  i: number,
) {
  const p = b.plant!
  if (active) {
    const a = b.institutions!
    a.risk = row[i + 2]
    b.unrest = row[i + 10]
    b.damage = row[i + 13]
    b.academy!.skilled = row[i + 17]
    a.graduates = row[i + 20]
    a.tuition = row[i + 21]
    a.ai = row[i + 24]
    a.computing = row[i + 25]
    if (row[i + 42]) recordDefault(w, b, a.loan!)
    if (row[i + 29]) {
      const loan = (a.loan ??= {
        borrower: shops[row[i + 33]].name,
        lender: shops[row[i + 34]].name,
        balance: 0,
        months: 0,
        missed: 0,
      })
      loan.balance = row[i + 30]
      loan.months = row[i + 31]
      loan.missed = row[i + 32]
    } else if (a.loan) a.loan = undefined
    if (row[i + 22] >= 0) {
      if (!a.cohort || w.day >= a.cohort.due)
        a.cohort = { people: row[i + 22], due: row[i + 23] }
    } else if (a.cohort) a.cohort = undefined
    a.defaults = row[i + 35]
    a.repaid = row[i + 36]
    a.ready = !!row[i + 37]
    a.autonomy = !!row[i + 38]
    a.safety = !!row[i + 39]
    if (row[i + 40] >= 0) {
      b.stock.energy = p.stock[2] = row[i + 5]
      p.stock[24] = row[i + 28]
      p.inputs[2] += row[i + 40]
      p.used[2] += row[i + 40]
      p.inputs[24] += row[i + 41]
      p.used[24] += row[i + 41]
    }
  }
  const lots = row[i + 53]
  let j = i + width
  for (const { shop: x } of shops) {
    x.reserves = row[j + 3]
    if (row[j + 6] >= 0) x.badDebt = row[j + 6]
    else if (x.badDebt != null) x.badDebt = undefined
    if (lots && trial?.fab === x) {
      x.profit = row[j + 2]
      x.cost = row[j + 10]
    }
    j += stride
  }
  if (!lots || !trial) return
  const { d, a, fab } = trial
  const bill = row[i + 54]
  const fee = payOrbitService(w, d, bill, fab)
  d.stock.energy = row[i + 46]
  d.stock.metal = row[i + 47]
  const stock = (p.quality ??= Array(p.stock.length).fill(1))
  const production = (p.outputGrade ??= Array(p.stock.length).fill(1))
  stock[21] = row[i + 51]
  production[21] = row[i + 52]
  a.lastTrial = w.day
  a.trials = (a.trials ?? 0) + lots
  a.labFees = (a.labFees ?? 0) + bill
  a.trialNet = bill - row[i + 55] - fee
}
