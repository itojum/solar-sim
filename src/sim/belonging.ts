import { initialCultures } from '../data/cultures'
import { earthUnions } from '../data/earthUnions'
import { earthCountries } from '../data/earthCountries'
import { createCultureTree, cultureDistance } from './cultures'
import { areaOf } from './interestRegions'
import { covers, eligibleParties } from './unions'
import type { Base, World } from './types'

const tree = createCultureTree(initialCultures)
const eu = earthUnions.find((u) => u.id === 'EU')!.countries
const founders = new Set(
  earthCountries
    .filter((c) => eu.includes(c.id))
    .flatMap((c) => c.cities.map((city) => city.id)),
)
type Scores = Record<string, number>

export function roots(b: Base): Scores {
  const area = areaOf(b)
  const values: Scores = b.bodyId === 'earth' ? { earth: 5 } : {}
  if (area)
    values[area] =
      area === '南米'
        ? 50
        : area === '欧州' && founders.has(b.cityId!)
          ? 65
          : 25
  return values
}

export function belonging(w: World, id: string, region: string) {
  const key = region === '地球' ? 'earth' : region
  let sum = 0,
    people = 0
  for (const k in w.bases) {
    const b = w.bases[k]
    if (b.ownerId !== id || !b.population || b.status === 'abandoned') continue
    people += b.population
    sum += b.population * ((b.cultures?.ties ?? roots(b))[key] ?? 0)
  }
  return people ? sum / people : 0
}

// Benefits are counted once even if two treaties cover the same shipment.
export function reviewBelonging(w: World) {
  for (const b of Object.values(w.bases)) {
    const c = b.cultures
    if (!c?.total || b.status === 'abandoned') continue
    const area = areaOf(b)
    const start = roots(b)
    const ties = (c.ties ??= { ...start })
    const f = w.factions[b.ownerId]
    const active =
      w.unionLedger?.unions.filter((u) =>
        u.clauses.some((cl) => {
          if (!['関税撤廃', '共同研究所', '案件別の共同出資', '事業単位の費用分担'].includes(cl.name))
            return false
          if (
            !covers(cl.scope, {
              body: b.bodyId,
              area,
              orbit: b.kind === 'station',
            })
          )
            return false
          const parties = eligibleParties(u, cl, w.day)
          return (
            parties.includes(b.ownerId) &&
            parties.some(
              (id) =>
                id !== b.ownerId &&
                f.tradeWindow?.some((row) => row.suppliers?.[id]),
            )
          )
        }),
      ) ?? []
    const visits =
      (b.demography?.recent ?? []).filter((row) => row[4] + row[5] > 0)
        .length >= 2
    const layers = new Set([
      b.bodyId,
      ...Object.keys(start),
      ...Object.keys(ties),
    ])
    for (const key of layers) {
      const home = key === area || key === b.bodyId
      const fighting =
        home &&
        w.wars?.some((war) => {
          if (
            war.attacker !== b.ownerId &&
            war.defender !== b.ownerId &&
            !war.campaign?.participants.some((p) => p.country === b.ownerId)
          )
            return false
          const site = w.bases[war.targetId]
          return site && (site.bodyId === key || areaOf(site) === key)
        })
      const projects = active.some(
        (u) => (u.sharedRegion === '地球' ? 'earth' : u.sharedRegion) === key,
      )
      const old = ties[key] ?? 0
      const target = start[key] ?? 0
      const unhappy = b.unrest >= 70
      const change = fighting
        ? -3
        : home && (projects || visits || unhappy)
          ? Number(projects) + Number(visits) * 0.5 - Number(unhappy)
          : Math.max(-0.25, Math.min(0.25, target - old))
      ties[key] = Math.min(100, Math.max(0, old + change))
    }
    // Local attachment concerns a settlement, separately from regional identity.
    c.local = Math.min(
      100,
      Math.max(
        0,
        (c.local ?? b.stability ?? 0) +
          (b.unrest >= 70 ? -1 : b.status === 'stable' ? 0.5 : 0),
      ),
    )
  }
}

// Use at most one profile per site per decision pass, never cache across saves.
export function migrationFriction(w: World) {
  let lineage: typeof tree | undefined
  const profiles = new Map<Base, ReturnType<typeof tree.profile>>()
  function profile(b: Base) {
    let p = profiles.get(b)
    if (!p) {
      lineage ??= w.culturalEvolution?.nodes.length
        ? createCultureTree([...initialCultures, ...w.culturalEvolution.nodes])
        : tree
      p = lineage.profile([b.cultures!.people])
      profiles.set(b, p)
    }
    return p
  }
  return (a: Base, b: Base) => {
    if (!a.cultures?.total || !b.cultures?.total) return 0
    return (cultureDistance(profile(a), profile(b)) ?? 0) / 100
  }
}
