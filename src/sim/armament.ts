import { bodyNames, record, relationKey, resources } from './core'
import { baseIndex } from './baseIndex'
import {
  canDeploy,
  ratifyArms,
  armsReview,
  type ArmsAccord,
} from './armControl'
import { counterReview, type Counter } from './counterUnion'
import { interestRegions, earthRegions } from './interestRegions'
import { eligibleParties, electorate } from './unions'
import { orderWarship } from './standingFleet'
import { localFaction } from './localTech'
import { transfer } from './logistics'
import { products } from './products'
import { participating } from './warOrders'
import {
  nextDefenceReview,
  assessThreat,
  type Pressure,
  type ThreatAssessment,
  type TheatreExposure,
  type EssentialSupply,
  type DefenceReview,
} from './threat'
import type { World, Faction } from './types'

type Strength = Record<string, Record<string, number>>
type Snapshot = { total: Strength; free: Strength }
type Review = {
  threat: ThreatAssessment
  policy: DefenceReview
  independentLow: boolean
  dependence: number
}
export type Armament = {
  day: number
  nextCouncil: number
  lastIncident?: string
  controls: ArmsAccord[]
  counters: Counter[]
  history: Snapshot[]
  reviews: Record<string, Record<string, Review>>
  decisions: Record<string, { target: string; result: string; day: number }>
  constraints: Record<string, number>
}

export function openArmament(day: number): Armament {
  return {
    day: day - 30,
    nextCouncil: day,
    history: [],
    reviews: {},
    counters: [],
    controls: [],
    decisions: {},
    constraints: {},
  }
}

function add(out: Strength, body: string, id: string, value: number) {
  const table = (out[body] ??= {})
  table[id] = (table[id] ?? 0) + value
}

// All observers use this same month-end picture. Idle hulls in the same
// port use one navigation check. Active orders never supply a second front.
function snapshot(w: World, bodies: Set<string>): Snapshot {
  const total: Strength = {},
    free: Strength = {}
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto || !f.fleet) continue
    const ports: Record<string, number> = {}
    for (const h of f.fleet.hulls)
      if (!h.mission && h.state === '現役' && h.ready <= w.day)
        ports[h.port] = (ports[h.port] ?? 0) + h.strength
    for (const key in ports) {
      const port = w.bases[key]
      if (!port || port.ownerId !== id || port.status === 'abandoned') continue
      const local = localFaction(port, f)
      for (const body of bodies) {
        if (body !== port.bodyId) {
          if (port.blockade) continue
          const route = transfer(w, port.bodyId, body, local)
          if (!route || route.arrive - w.day > 180) continue
        }
        add(total, body, id, ports[key])
        if (!port.blockade) add(free, body, id, ports[key])
      }
    }
  }
  for (const key in w.ships) {
    const s = w.ships[key]
    if (
      s.kind !== 'warship' ||
      s.returning ||
      (s.readyDay ?? 0) > w.day ||
      (s.route && s.route.arrive > w.day + 180)
    )
      continue
    add(total, s.route?.to ?? s.bodyId, s.ownerId, s.strength)
  }
  return { total, free }
}

const essentials = [0, 2, 3, 4, 5, 12]
function imports(w: World, f: Faction) {
  const rows = f.tradeWindow
  const result = new Map<string, EssentialSupply[]>()
  if (!rows?.length) return result
  const totals = new Map<string, number[]>()
  const incoming = essentials.map(() => 0)
  const supply = [...incoming],
    stock = [...incoming],
    demand = [...incoming]
  for (const b of baseIndex(w).byOwner.get(f.id) ?? []) {
    if (b.status === 'abandoned') continue
    for (let i = 0; i < essentials.length; i++) {
      const item = essentials[i]
      stock[i] +=
        item < 5 ? b.stock[resources[item]] : (b.plant?.stock[item] ?? 0)
    }
  }
  for (const row of rows) {
    for (let i = 0; i < essentials.length; i++) {
      const item = essentials[i]
      incoming[i] += row.incoming[item] ?? 0
      supply[i] += row.made[item] ?? 0
      demand[i] += row.used[item] ?? 0
    }
    for (const id in row.volumes) {
      if (id === f.id || !w.factions[id] || w.factions[id].mergedInto) continue
      const basket = row.volumes[id]
      for (let i = 0; i < essentials.length; i++) {
        const n = basket[essentials[i]]
        if (!n) continue
        let v = totals.get(id)
        if (!v) totals.set(id, (v = essentials.map(() => 0)))
        v[i] += n
      }
    }
  }
  const scale = 3 / rows.length
  for (const [id, volumes] of totals) {
    const goods: EssentialSupply[] = []
    for (let i = 0; i < essentials.length; i++) {
      const n = volumes[i]
      if (n <= 0 || !incoming[i] || !demand[i]) continue
      goods.push({
        good: products[essentials[i]].name,
        imports: incoming[i],
        fromCounterpart: n,
        demand90: scale * demand[i],
        reserves: stock[i],
        alternative90: scale * Math.max(0, supply[i] + incoming[i] - n),
      })
    }
    if (goods.length) result.set(id, goods)
  }
  return result
}

function approved(w: World, free: Strength) {
  const aid = new Map<string, Set<string>>()
  for (const u of w.unionLedger?.unions ?? [])
    for (const c of u.clauses) {
      if (c.name !== '対象国と戦域を限る共同参戦' || c.scope.kind === 'all')
        continue
      const parties = eligibleParties(u, c, w.day)
      const body = c.scope.kind === 'area' ? 'earth' : c.scope.body
      if (!free[body]) continue
      for (const target of c.targets ?? [])
        for (const id of parties) {
          const key = id + ':' + target + ':' + body
          let allies = aid.get(key)
          if (!allies) aid.set(key, (allies = new Set()))
          for (const other of parties)
            if (id !== other && other !== target && free[body][other])
              allies.add(other)
        }
    }
  return (id: string, target: string, body: string) => {
    let n = 0
    const allies = aid.get(id + ':' + target + ':' + body)
    if (allies) for (const ally of allies) n += free[body][ally]
    return n
  }
}

function decide(
  w: World,
  book: Armament,
  f: Faction,
  reviews: Record<string, Review>,
) {
  const id = f.id
  let target = ''
  for (const other in reviews) {
    const { policy, threat } = reviews[other]
    if (!policy.reinforcing || !threat.militaryLead || threat.score < 45)
      continue
    if (!target || threat.score > reviews[target].threat.score) target = other
  }
  const previous = book.decisions[id]
  if (!target) {
    const fleet = f.fleet
    if (
      !fleet ||
      !previous ||
      Object.values(reviews).some((r) => r.policy.reinforcing) ||
      w.wars.some((war) => participating(war, id))
    )
      return
    const h = fleet.hulls.find((h) => !h.mission && h.state === '現役')
    if (h && reviews[previous.target]?.policy.low === 12) {
      h.state = '予備役'
      book.decisions[id] = {
        day: w.day,
        target: previous.target,
        result: '予備役化',
      }
    }
    return
  }
  const reason = reviews[target].threat.reasons.find(
    (r) => r.kind === 'deployment' && r.points === reviews[target].threat.score,
  )
  if (reason?.kind !== 'deployment' || f.overlordId) return
  const body = reason.theatre
  const idle = f.fleet?.hulls.find(
    (h) =>
      !h.mission && h.state === '予備役' && w.bases[h.port]?.bodyId === body,
  )
  let result: string = '船台不足'
  if (idle && canDeploy(w, id, w.bases[idle.port], 0)) {
    // Reinstatement first needs a paid supply cycle and an available crew.
    idle.state = '稼働制限'
    idle.next = w.day
    result = '予備役の補給審査'
  } else {
    const sites = baseIndex(w).byOwner.get(id) ?? []
    for (const b of sites) {
      if (b.bodyId !== body && !transfer(w, b.bodyId, body, localFaction(b, f)))
        continue
      // Do not displace previously accepted passenger and freight orders.
      if (b.shipOrders?.length || (b.buildUntil ?? 0) > w.day) continue
      const outcome = orderWarship(w, b, 10)
      if (outcome !== '船台不足') result = outcome
      if (outcome === '発注済み') {
        record(
          w,
          'diplomacy',
          f.name + 'が' + bodyNames[body] + 'の防衛用に常備艦を発注',
          [id, target, b.id],
          body,
        )
        break
      }
    }
  }
  book.constraints[result] = (book.constraints[result] ?? 0) + 1
  book.decisions[id] = { target, result, day: w.day }
}

function negotiate(w: World, book: Armament) {
  if (!w.unionLedger) return
  const willing = Object.values(w.factions).filter(
    (f) =>
      !f.mergedInto &&
      !f.overlordId &&
      f.fleet?.hulls.length &&
      !w.wars.some((war) => participating(war, f.id)) &&
      !book.controls.some((a) => a.members.includes(f.id)) &&
      !Object.values(book.reviews[f.id] ?? {}).some(
        (r) => r.policy.reinforcing,
      ),
  )
  const signed = new Set<string>()
  for (const a of willing) {
    if (signed.has(a.id)) continue
    for (const b of willing) {
      if (b === a || signed.has(b.id)) continue
      const trust = w.relations[relationKey(a.id, b.id)] ?? 0
      if (
        trust < 10 ||
        (book.reviews[a.id]?.[b.id]?.policy.low ?? 12) < 12 ||
        (book.reviews[b.id]?.[a.id]?.policy.low ?? 12) < 12
      )
        continue
      const zone = Object.values(w.bases).find(
        (site) =>
          site.bodyId !== 'earth' &&
          site.ownerId === a.id &&
          site.status !== 'abandoned' &&
          baseIndex(w)
            .byOwner.get(b.id)
            ?.some((p) => p.bodyId === site.bodyId && p.status !== 'abandoned'),
      )?.bodyId
      const level = trust >= 50 ? 3 : trust >= 25 ? 2 : 1
      if (!ratifyArms(w, [a.id, b.id], level, zone)) continue
      signed.add(a.id)
      signed.add(b.id)
      break
    }
  }
}

export function reviewArmament(w: World) {
  if (w.scenario !== 'countries') return
  const book = (w.armament ??= openArmament(w.day))
  if (book.day + 30 > w.day) return
  book.day = w.day
  const interests = interestRegions(w)
  const sites = new Map<string, Set<string>>()
  const bodies = new Set<string>()
  for (const [region, rows] of interests) {
    const body = earthRegions.some((r) => region === r) ? 'earth' : region
    for (const [id, row] of rows) {
      if (row.score < 50) continue
      let set = sites.get(id)
      if (!set) sites.set(id, (set = new Set()))
      set.add(body)
      bodies.add(body)
    }
  }
  const previous = book.history.at(-1)
  const year = book.history.length === 13 ? book.history[0].total : undefined
  const total = previous?.total ?? {}
  const aid = approved(w, previous?.free ?? {})
  const next: Armament['reviews'] = {}
  // Only opposing members in a still-live proposal face this pressure.
  const delegations = new Map<string, Map<string, number>>()
  for (const u of w.unionLedger?.unions ?? []) {
    const proposal = w.unionLedger?.politics?.reviews[u.id]?.autonomy
    if (!proposal || u.level !== 4) continue
    const current = new Set(electorate(u, w.day))
    for (const id of proposal.affected) {
      if (!current.has(id)) continue
      const row = delegations.get(id) ?? new Map<string, number>()
      for (const [sponsor, share] of proposal.sponsors)
        if (current.has(sponsor))
          row.set(sponsor, Math.max(share, row.get(sponsor) ?? 0))
      delegations.set(id, row)
    }
  }
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    const flows = imports(w, f)
    const old = book.reviews[id] ?? {}
    const targets = new Set([...flows.keys(), ...Object.keys(old)])
    const relevant = sites.get(id) ?? new Set<string>()
    for (const body of relevant)
      for (const other in total[body]) targets.add(other)
    const pressure: Record<string, Pressure> = {}
    for (const r of w.incidents?.reviews ?? []) {
      if (r.ballot.actor !== id || r.day <= w.day) continue
      const victim = r.ballot.victim
      targets.add(victim)
      pressure[victim] = { leadsSanctions: true }
    }
    for (const [sponsor, share] of delegations.get(id) ?? []) {
      targets.add(sponsor)
      ;(pressure[sponsor] ??= {}).autonomyProposalShare = share
    }
    for (const war of w.wars) {
      if (war.defender !== id) continue
      // Match the two concrete victory terms in conflicts(). A strike
      // against a non-capital city or station has no territorial demand.
      const site = w.bases[war.targetId]
      if (!site || site.ownerId !== id) continue
      const subordination = site.id === f.capitalId
      if (!subordination && site.kind !== 'colony') continue
      targets.add(war.attacker)
      const demands = (pressure[war.attacker] ??= {})
      if (subordination) demands.subordination = true
      else demands.cession = true
    }
    const reviews = (next[id] = {} as Record<string, Review>)
    for (const other of targets) {
      if (other === id || !w.factions[other] || w.factions[other].mergedInto)
        continue
      const theatres: TheatreExposure[] = []
      for (const theatre of relevant) {
        const opposing = total[theatre]?.[other] ?? 0
        if (!opposing) continue
        theatres.push({
          theatre,
          opposing,
          inhabited: false,
          interest: 50,
          yearAgo: year ? (year[theatre]?.[other] ?? 0) : undefined,
          defence: total[theatre][id] ?? 0,
          approvedAid: aid(id, other, theatre),
        })
      }
      const supplies = flows.get(other) ?? []
      const threat = assessThreat(theatres, supplies, pressure[other] ?? {})
      const policy = nextDefenceReview(old[other]?.policy, threat)
      if (
        !theatres.length &&
        !supplies.length &&
        !threat.score &&
        policy.low === 12 &&
        old[other]?.policy.low === 12
      )
        continue
      let dependence = 0
      for (const s of supplies)
        dependence = Math.max(dependence, s.fromCounterpart / s.imports)
      const independentLow =
        threat.score < 45 &&
        theatres.every(
          (t) =>
            !t.approvedAid ||
            assessThreat([{ ...t, approvedAid: 0 }], [], {}).score < 45,
        )
      reviews[other] = { threat, policy, independentLow, dependence }
    }
  }
  book.reviews = next
  const annual = w.day >= book.nextCouncil
  counterReview(w, book, interests)
  armsReview(w)
  if (annual) negotiate(w, book)
  for (const id in next) decide(w, book, w.factions[id], next[id])
  book.history.push(snapshot(w, bodies))
  if (book.history.length > 13) book.history.shift()
}
