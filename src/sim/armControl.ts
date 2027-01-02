import type { Base, World } from './types'
import type { ClauseName } from '../data/unionClauses'
import { eligibleParties, type Union } from './unions'
import { applyDiplomaticIncident } from './diplomaticIncidents'
import { record } from './core'

type Inventory = {
  strength: number
  building: number
  deployed: Record<string, number>
  bases: string[]
}

export type ArmsAccord = {
  id: string
  since: number
  until: number
  members: string[]
  limits: Record<string, number>
  baseline: Record<string, number>
  zone?: string
  facility?: string
  deadline: number
  rate: number
  reports: Record<string, Inventory>
  inspection?: number
  // Country submissions precede combat. The same month's inspection
  // independently counts ships after combat and before dismantling.
  retention?: Record<string, { since: number; reviewed: number }>
  refused?: Record<string, number>
  differences?: Record<string, number>
  filings?: Record<string, { day: number; report: Inventory }>
  dispute: Record<string, number>
}

export function inventory(w: World, country: string): Inventory {
  const deployed: Record<string, number> = {}
  const assigned = new Set<string>()
  let strength = 0,
    building = 0
  function add(body: string, n: number) {
    deployed[body] = (deployed[body] ?? 0) + n
  }
  for (const h of w.factions[country].fleet?.hulls ?? []) {
    if (h.mission) {
      assigned.add(h.mission)
      if (!w.ships[h.mission]) continue
    }
    strength += h.strength
    if (h.state === '建造中') building += h.strength
    if (!h.mission && h.state !== '予備役' && h.state !== '建造中') {
      const b = w.bases[h.port]
      if (b) add(b.bodyId, h.strength)
    }
  }
  for (const id in w.ships) {
    const s = w.ships[id]
    if (s.ownerId !== country || s.kind !== 'warship') continue
    if (!assigned.has(id)) strength += s.strength
    if (s.readyDay !== undefined && s.readyDay > w.day) building += s.strength
    else if (!s.returning) add(s.route?.to ?? s.bodyId, s.strength)
  }
  const bases: string[] = []
  for (const id in w.orbitalDepots) {
    const d = w.orbitalDepots[id]
    if (d.ownerId === country && d.investment?.tenant === '防衛' && !d.retired)
      bases.push(id)
  }
  return { strength, building, deployed, bases }
}

function bound(w: World, a: ArmsAccord, country: string, name: ClauseName) {
  if (a.until <= w.day || !a.members.includes(country)) return false
  const u = w.unionLedger?.unions.find((u) => u.id === a.id)
  const c = u?.clauses.find((c) => c.name === name)
  return !!u && !!c && eligibleParties(u, c, w.day).includes(country)
}

function inside(a: ArmsAccord, b: Base) {
  return a.zone === b.bodyId && (!a.facility || a.facility === b.id)
}

export function canBase(w: World, country: string, b: Base) {
  return !w.armament?.controls.some(
    (a) => inside(a, b) && bound(w, a, country, '基地建設制限'),
  )
}

// Civilian relief and ships returning home never enter this check.
export function canDeploy(
  w: World,
  country: string,
  b: Base,
  newStrength: number,
) {
  for (const a of w.armament?.controls ?? []) {
    if (inside(a, b) && bound(w, a, country, '局地的な非武装区域')) return false
    if (
      newStrength > 0 &&
      bound(w, a, country, '艦隊保有限度') &&
      inventory(w, country).strength + newStrength > a.limits[country]
    )
      return false
  }
  return true
}

export function ratifyArms(
  w: World,
  members: string[],
  level: 1 | 2 | 3,
  zone?: string,
  rate = 0.2,
  facility?: string,
) {
  const ledger = w.unionLedger
  const book = w.armament
  if (
    !ledger ||
    !book ||
    members.length < 2 ||
    new Set(members).size !== members.length ||
    members.some((id) => !w.factions[id] || w.factions[id].mergedInto) ||
    !(rate >= 0 && rate <= 1) ||
    (facility && w.bases[facility]?.bodyId !== zone)
  )
    return
  const since = w.day,
    until = since + 360 * 5
  const id = 'arms-' + [...members].sort().join('-') + '-' + since
  if (book.controls.some((a) => a.id === id)) return
  const a: ArmsAccord = {
    id,
    since,
    until,
    zone,
    facility,
    members: [...members],
    baseline: {},
    limits: {},
    deadline: since + 720,
    rate,
    reports: {},
    dispute: {},
  }
  for (const country of members) {
    const n = inventory(w, country).strength
    a.baseline[country] = n
    a.limits[country] = n
  }
  const names: ClauseName[] = ['軍備の集計報告']
  if (zone) names.push('局地的な非武装区域')
  if (level >= 2) {
    names.push('艦隊保有限度', '相互軍縮')
    if (zone) names.push('基地建設制限')
  }
  if (level === 3) names.push('共同査察')
  const u: Union = {
    id,
    name: '軍備管理協定',
    admission: ['協力'],
    level,
    members: members.map((country) => ({ country, since })),
    clauses: names.map((name) => ({
      name,
      required: true,
      since,
      until,
      ratified: [...members],
      scope:
        zone && (name === '局地的な非武装区域' || name === '基地建設制限')
          ? { kind: 'body', body: zone, orbit: true }
          : { kind: 'all' },
    })),
  }
  ledger.unions = [...ledger.unions, u]
  book.controls.push(a)
  record(
    w,
    'diplomacy',
    '軍備管理協定を批准（Lv.' + level + '）',
    members,
    zone,
  )
  return a
}

// The public report and the inspected inventory are separate snapshots.
// Do not backdate a filing when a save predates the reporting rule.
export function submitArmsReports(w: World) {
  for (const a of w.armament?.controls ?? []) {
    for (const id of a.members) {
      if (!bound(w, a, id, '軍備の集計報告')) continue
      const filings = (a.filings ??= {})
      if (filings[id]?.day === w.day) continue
      filings[id] = { day: w.day, report: inventory(w, id) }
    }
  }
}

// Called after the legal succession of memberships and the actual transfer
// of fleet assets. Keep the agreed cap, not the heir's inflated inventory.
// A declaration, suspected breach or policy choice is personal to its author.
export function inheritArms(w: World, from: string, to: string) {
  const book = w.armament
  if (!book || !w.unionLedger || from === to) return
  const unions = w.unionLedger.unions
  book.controls = book.controls.filter((a) => {
    if (!a.members.includes(from)) return true
    const u = unions.find((u) => u.id === a.id)
    const c = u?.clauses.find((c) => c.name === '軍備の集計報告')
    const parties = u && c ? eligibleParties(u, c, w.day) : []
    if (parties.length < 2) return false
    if (parties.includes(to)) {
      a.baseline[to] = (a.baseline[to] ?? 0) + a.baseline[from]
      a.limits[to] = (a.limits[to] ?? 0) + a.limits[from]
      a.reports[to] = inventory(w, to)
    }
    a.members = parties
    delete a.limits[from]
    delete a.baseline[from]
    delete a.reports[from]
    delete a.dispute[from]
    delete a.retention?.[from]
    delete a.refused?.[from]
    delete a.differences?.[from]
    delete a.filings?.[from]
    delete a.filings?.[to]
    return true
  })
  for (const a of book.counters) {
    if (!a.parties.includes(from)) continue
    const u = unions.find((u) => u.id === a.union)
    const key = [a.purpose, a.region, a.target, a.since].join('-')
    const c = u?.clauses.find((c) => c.counter === key)
    a.parties = u && c ? eligibleParties(u, c, w.day) : []
  }
}

// A government can explicitly prioritize its own offensive operation over
// dismantling available active hulls. Never infer intent from missing reports,
// a ship under construction, a defensive deployment or a cash shortfall.
function retainForOffence(w: World, id: string, shortfall: number) {
  const f = w.factions[id]
  if (
    shortfall <= 0 ||
    !f.fleet ||
    f.course?.name !== '軍備増強' ||
    f.course.until <= w.day ||
    !f.budget ||
    f.budget.balance < 0 ||
    f.budget.reserves <= 0 ||
    !w.wars.some((war) => war.attacker === id) ||
    w.wars.some(
      (war) =>
        war.defender === id ||
        war.campaign?.participants.some(
          (p) =>
            p.side === 'defender' &&
            p.country === id &&
            p.settled === undefined,
        ),
    )
  )
    return false
  let eligible = 0
  for (const h of f.fleet.hulls) {
    const port = w.bases[h.port]
    if (
      !h.mission &&
      h.state === '現役' &&
      port?.ownerId === id &&
      !port.blockade &&
      port.status !== 'evacuating' &&
      port.status !== 'abandoned'
    )
      eligible += h.strength
  }
  return eligible >= shortfall
}

export function armsReview(w: World) {
  const book = w.armament!
  for (const a of book.controls) {
    for (const id of a.members) {
      if (!bound(w, a, id, '軍備の集計報告')) continue
      const fleet = w.factions[id].fleet
      const inspect =
        bound(w, a, id, '共同査察') && w.day >= (a.inspection ?? a.since) + 90
      const observed = inventory(w, id)
      const filed = a.filings?.[id]
      const report = filed?.day === w.day ? filed.report : undefined
      const mismatch =
        inspect &&
        report &&
        (report.strength !== observed.strength ||
          report.building !== observed.building ||
          report.bases.join() !== observed.bases.join() ||
          Object.keys(report.deployed).length !==
            Object.keys(observed.deployed).length ||
          Object.keys(report.deployed).some(
            (body) => observed.deployed[body] !== report.deployed[body],
          ))
      if (mismatch) (a.differences ??= {})[id] = w.day
      const cut = bound(w, a, id, '相互軍縮')
      const progress =
        w.day >= a.deadline ? 1 : w.day >= (a.since + a.deadline) / 2 ? 0.5 : 0
      if (cut) a.limits[id] = a.baseline[id] * (1 - progress * a.rate)
      const zone =
        a.zone && bound(w, a, id, '局地的な非武装区域') && w.day >= a.since + 90
      // Only uncommitted completed vessels may be dismantled. Standby alone
      // never counts toward the reduction. Retire reserve ships first.
      let retain = false
      if (fleet && (cut || zone)) {
        let total = observed.strength
        for (const reserve of [true, false]) {
          if (!reserve && cut && progress > 0)
            retain = retainForOffence(w, id, total - a.limits[id])
          for (let i = fleet.hulls.length - 1; i >= 0; i--) {
            const h = fleet.hulls[i]
            if (
              h.mission ||
              h.state === '建造中' ||
              reserve !== (h.state === '予備役')
            )
              continue
            if (
              !(
                cut &&
                total > a.limits[id] &&
                !(retain && h.state === '現役')
              ) &&
              !(zone && w.bases[h.port] && inside(a, w.bases[h.port]))
            )
              continue
            total -= h.strength
            fleet.hulls.splice(i, 1)
            fleet.retired++
          }
        }
      }
      const after = inventory(w, id)
      a.reports[id] = after
      const violation =
        mismatch ||
        (cut && after.strength > a.limits[id]) ||
        (zone &&
          !!after.deployed[a.zone!] &&
          (!a.facility ||
            Object.values(w.ships).some(
              (s) =>
                s.ownerId === id &&
                s.kind === 'warship' &&
                !s.returning &&
                s.targetId === a.facility,
            )))
      if (violation) {
        if (!a.dispute[id]) {
          a.dispute[id] = w.day
          record(w, 'diplomacy', '軍備管理協定の是正協議を開始', [id], a.zone)
        }
      } else delete a.dispute[id]
      if (
        retain &&
        after.strength > a.limits[id] &&
        retainForOffence(w, id, after.strength - a.limits[id])
      ) {
        const retention = (a.retention ??= {})
        const prior = retention[id]
        if (!prior || prior.reviewed + 30 < w.day) {
          retention[id] = { since: w.day, reviewed: w.day }
          record(
            w,
            'diplomacy',
            w.factions[id].name + 'が進行中の攻勢を優先し、軍縮案の修正を要求',
            [id],
          )
        } else {
          prior.reviewed = w.day
          if (w.day >= prior.since + 60 && !a.refused?.[id]) {
            const incident = confirmRefusal(w, a, id)
            if (incident) {
              ;(a.refused ??= {})[id] = w.day
              record(
                w,
                'diplomacy',
                w.factions[id].name +
                  'が攻勢用の現役艦を維持するため軍縮の是正を拒否。悪名+' +
                  incident.points,
                [id, incident.victim],
              )
            }
          }
        }
      } else delete a.retention?.[id]
    }
    if (
      w.day >= (a.inspection ?? a.since) + 90 &&
      bound(w, a, a.members[0], '共同査察')
    )
      a.inspection = w.day
  }
  book.controls = book.controls.filter((a) => a.until > w.day)
  if (
    w.unionLedger &&
    w.unionLedger.unions.some((u) => u.id.startsWith('arms-'))
  )
    w.unionLedger.unions = w.unionLedger.unions.filter(
      (u) =>
        !u.id.startsWith('arms-') ||
        u.clauses.some((c) => c.until === undefined || c.until > w.day),
    )
}

// A shortage or a late inspection is not in itself proof of refusal.
function confirmRefusal(w: World, accord: ArmsAccord, actor: string) {
  const victim = accord.members.find((id) => id !== actor)
  if (
    !w.incidents ||
    !victim ||
    !accord.dispute[actor] ||
    !bound(w, accord, actor, '軍備の集計報告')
  )
    return
  const obligation = accord.id + ':' + actor
  return applyDiplomaticIncident(w.incidents, w.relations, new Map(), [], {
    day: w.day,
    actor,
    victim,
    actionId: obligation,
    regions: [],
    guarantors: [],
    violations: [{ kind: 'default', obligation }],
    clauses: [accord.id],
  })
}
