import { mines } from './mine-study'
import { step, resources } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { consumerIndex } from '../src/sim/cpi'
import { workplace, occupations } from '../src/sim/occupations'
import { basicRate } from '../src/sim/basicCatalog'
import { refresh } from '../src/sim/economy'
import type { Save } from '../src/worker/types'
import type { Base, Business } from '../src/sim/types'

// Occupations are estimated from posts. Preserve changes in job mix
// separately, rather than interpreting every change as a transfer.
const vector = () => occupations.map(() => 0)
function shares(b: Base) {
  const rows = new Map<string, number[]>()
  for (const [name, x] of Object.entries(b.businesses ?? {}))
    if (x.workers)
      rows.set(
        name,
        workplace(b, name).map((n) => n / x.workers!),
      )
  return rows
}
export function audit(save: Save, days: number, intervention: string) {
  const w = save.world
  const exportsBySeller: Record<string, number> = {}
  Object.assign(globalThis, {
    metalSale: (s: string, n: number) =>
      (exportsBySeller[s] = (exportsBySeller[s] ?? 0) + n),
  })
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  const city = Object.values(w.bases).find((b) => b.name === 'ニューデリー')!
  if (!city) throw Error('ニューデリーが必要です')
  const survey = mines(w, city.ownerId)
  const cities = Object.values(w.bases).filter(
    (b) => b.bodyId === 'earth' && !b.ring && b.kind === 'city',
  )
  let moves = new WeakMap<Business, { from: number; to: number }>()
  function flow(x: Business) {
    if (!moves.has(x)) moves.set(x, { from: 0, to: 0 })
    return moves.get(x)!
  }
  Object.assign(globalThis, {
    jobMove: (source: Business, dest: Business, n: number) => {
      flow(source).from += n
      flow(dest).to += n
    },
  })
  const lost = vector(),
    departed = vector(),
    participation = vector(),
    fromMoves = vector()
  const history = new Map(
    cities.map((b) => [
      b,
      {
        population: b.population,
        employed: b.occupations?.employed.slice() ?? vector(),
        senior: b.demography?.seniorParticipation ?? 0,
      },
    ]),
  )
  const prev = new Map(cities.map((b) => [b, shares(b)]))
  function census() {
    const totals = vector()
    let commerce = 0
    for (const b of cities) {
      commerce += b.businesses?.['商業・生活支援']?.workers ?? 0
      totals.forEach((_, i) => (totals[i] += b.occupations?.employed[i] ?? 0))
    }
    return { totals, commerce }
  }
  const opening = census()
  const hire = vector(),
    release = vector(),
    movedIn = vector(),
    movedOut = vector()
  const population = { deaths: 0, arrivals: 0, exits: 0, seniorChange: 0 }
  const seniors = cities.reduce(
    (s, b) => s + (b.demography?.seniorParticipation ?? 0) * b.population,
    0,
  )
  const months = []
  if (intervention === 'metalPrice') {
    for (const b of Object.values(w.bases))
      if (b.plant && ['moon', 'mars'].includes(b.bodyId)) b.plant.price[1] *= 2
  } else if (intervention === 'metal') {
    city.stock.metal = city.plant!.stock[1] = 0
    refresh(city, w.factions[city.ownerId])
  } else if (
    !['base', 'shared', 'noSwitch', 'noTraining'].includes(intervention)
  )
    throw Error('未知の試験')
  for (let d = 0; d < days; d++) {
    step(w)
    if (w.accountsDay !== w.day) continue
    survey.capture()
    for (const b of cities) {
      const last = b.demography?.recent.at(-1)
      if (last) {
        const h = history.get(b)!
        // Population totals are observed. Conditional on equal exposure to
        // losses across jobs, approximate the components of the separation pool.
        for (let i = 0; i < h.employed.length; i++) {
          const weight = h.employed[i] / Math.max(1, h.population)
          lost[i] += weight * (last[1] + last[2] + last[3])
          departed[i] += weight * last[5]
          fromMoves[i] += weight * last[4]
          participation[i] +=
            (h.employed[i] *
              Math.max(
                0,
                h.senior - (b.demography?.seniorParticipation ?? 0),
              )) /
            Math.max(0.01, (b.labor?.force ?? 0) / Math.max(1, b.population))
        }
        history.set(b, {
          population: b.population,
          employed: b.occupations?.employed.slice() ?? vector(),
          senior: b.demography?.seniorParticipation ?? 0,
        })
        population.deaths += last[1] + last[2] + last[3]
        population.arrivals += last[4]
        population.exits += last[5]
      }
      const prior = prev.get(b)!,
        now = shares(b)
      for (const [name, x] of Object.entries(b.businesses ?? {})) {
        const counts = moves.get(x)
        const before = prior.get(name),
          after = now.get(name)
        if (before)
          for (let i = 0; i < before.length; i++) {
            movedOut[i] += before[i] * (counts?.from ?? 0)
            release[i] +=
              before[i] * Math.max(0, (x.departures ?? 0) - (counts?.from ?? 0))
          }
        if (after)
          for (let i = 0; i < after.length; i++) {
            movedIn[i] += after[i] * (counts?.to ?? 0)
            hire[i] +=
              after[i] * Math.max(0, (x.hired ?? 0) - (counts?.to ?? 0))
          }
      }
      prev.set(b, now)
    }
    moves = new WeakMap()
    const b = city,
      p = b.plant!,
      cpi = consumerIndex(b)
    months.push({
      day: w.day,
      earthMetal: cities.reduce((sum, b) => sum + (b.plant?.made[1] ?? 0), 0),
      digging: p.digging?.[1],
      graduates: b.occupations?.graduates,
      items: resources.map((r, i) => {
        const name = b.facilities[i].type,
          x = b.businesses![name]
        const cost = p.productionCost?.[i] ?? 0
        const net = p.price[i] - (p.freight?.[i] ?? 0)
        const planned = p.plan?.[i] ?? 0,
          capacity = p.available?.[i] ?? 0
        return {
          r,
          workers: x.workers,
          jobs: x.jobs,
          openings: x.openings,
          trainedLimit: x.trainedLimit ?? null,
          hired: x.hired,
          rate: basicRate(b, i),
          automation: b.equipment?.[name]?.levels.automation,
          realWage: ((x.wage ?? 0) * 100) / cpi,
          cash: x.reserves,
          stock: b.stock[r],
          target: b.reserves[r],
          orders: p.forecast?.[i],
          capacity,
          planned,
          made: p.made[i],
          gap: Math.max(0, (p.forecast?.[i] ?? 0) - capacity),
          price: p.price[i],
          net,
          cost,
          margin: net - cost,
          limit:
            planned > capacity + 1e-6
              ? '投入不足'
              : planned + 1e-6 < capacity
                ? '需要'
                : '能力',
        }
      }),
    })
  }
  population.seniorChange =
    cities.reduce(
      (s, b) => s + (b.demography?.seniorParticipation ?? 0) * b.population,
      0,
    ) - seniors
  const closing = census()
  const rows = occupations.map((name, i) => {
    const change = closing.totals[i] - opening.totals[i]
    const scale = Math.min(
      1,
      release[i] / Math.max(1, lost[i] + departed[i] + participation[i]),
    )
    const deaths = scale * lost[i],
      emigration = scale * departed[i],
      retired = scale * participation[i]
    const immigration = Math.min(hire[i], fromMoves[i])
    return {
      name,
      estimated: {
        deaths,
        emigration,
        retired,
        otherRelease: release[i] - deaths - emigration - retired,
        immigration,
        otherHire: hire[i] - immigration,
      },
      opening: opening.totals[i],
      change,
      hire: hire[i],
      release: release[i],
      movedIn: movedIn[i],
      movedOut: movedOut[i],
      other: change - hire[i] + release[i] - movedIn[i] + movedOut[i],
    }
  })
  return {
    rows,
    survey,
    exportsBySeller,
    commerce: [opening.commerce, closing.commerce],
    population,
    months,
  }
}
