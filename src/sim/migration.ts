import { transferCultures, syncCultures } from './cultureLedger'
import { resettle } from './scheduleWasm'
import { residentBook } from './migrationWallets'
import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import { shipIds } from './shipIds'
import { redistributeEmptyGroups } from './households'
import { directMigration } from './movementHistory'
import { moveFundUnits } from './baggage'
import { foodCover } from './spoilage'
import { consumerIndex } from './cpi'
import { serviceAccess } from './services'
import { clamp, record, relationKey, START_DAY } from './core'
import { usableCapacity } from './habitat'
import { boardSkills, landSkills } from './labs'
import { livingStandard } from './living'
import { residentsChanged } from './economy'
import type { World, Base, Ship } from './types'

import { recruitment } from './immigration'

// Compare disposable pay using the same fixed goods basket across borders.
// A local wage benchmark rises with automation and masks productivity gaps.
function opportunities(b: Base) {
  const l = b.labor
  const net = l?.employed
    ? Math.max(0, l.payroll - l.incomeTax - (b.insurance?.premiums ?? 0)) /
      Math.max(1, l.contractedWorkers ?? l.paidWorkers ?? l.employed)
    : 0
  const real = (net * 100) / consumerIndex(b)
  // 0.12 is opening reference pay net of standard income tax in internal
  // units. Bound outliers at tiny settlements with very few paid workers.
  return {
    wages: 28 * Math.log(clamp(real / 0.12, 4, 0.25)),
    living: (livingStandard([b])?.score ?? 0) * 0.64,
  }
}

export function appeal(b: Base, room: number, terms = opportunities(b)) {
  const l = b.labor,
    households = b.households
  return (
    terms.living -
    30 * (b.housing?.burden ?? 0) +
    terms.wages +
    12 * clamp(room * 4, 1) +
    25 * clamp((l?.vacancyRate ?? 0) * 6, 1) -
    44 * (l?.unemployment ?? 0) -
    0.34 * b.unrest -
    12 * (households?.poverty ?? 0) -
    15 * (households?.hardship ?? 0) +
    (b.institutions?.safety ? 2 : 0) +
    4 * serviceAccess(b, '保育') +
    2 * serviceAccess(b, '介護') +
    (b.institutions?.autonomy ? 2 : 0) -
    12 * b.damage
  )
}
// Only a sustained shortfall combined with depleted physical buffers
// triggers relocation. Empty stores alone can reflect just-in-time supply.
function flight(b: Base, supply: number) {
  return b.kind === 'city' && supply < 0.045
    ? clamp(1 - (b.basicCoverage ?? 1) / 0.82, 1) * (1 - supply / 0.045)
    : 0
}

function profile(w: World, b: Base) {
  const housing = usableCapacity(b, w.factions[b.ownerId])
  const space = Math.max(
    0,
    Math.floor(housing - b.population - (b.visitors ?? 0)),
  )
  const vacancy = b.labor?.vacancyRate ?? 0
  const unemp = b.labor?.unemployment ?? 0
  const distress = clamp(
    Math.max(
      (b.unrest - 50) / 40,
      (unemp - 0.2) / 0.3,
      (b.households?.hardship ?? 0) - 0.12,
      0.78 - (b.basicCoverage ?? 1),
    ),
    1,
  )
  // Turnover leaves a small number of openings even at full employment.
  const invitation = recruitment(w, b)
  const intake =
    b.population *
    (0.00038 + Math.min(0.004, 0.025 * vacancy) + 0.001 * invitation) *
    clamp(1 - 3 * unemp, 1)
  const supply = Math.min(
    b.stock.water / b.reserves.water,
    foodCover(b),
    b.stock.energy / b.reserves.energy,
  )
  const beds =
    b.unrest < 70 && supply > 0.12 && (b.basicCoverage ?? 1) > 0.82
      ? Math.floor(Math.min(space, intake))
      : 0
  // A host may provide short-term shelter even without an open job.
  // Share actual rooms with normal hires and passengers already en route.
  const shelter =
    b.kind === 'city' &&
    supply > 0.12 &&
    (b.basicCoverage ?? 1) >= 0.95 &&
    b.damage < 0.25 &&
    b.unrest < 60
      ? Math.floor(Math.min(space, b.population * 0.002))
      : 0
  const terms = opportunities(b)
  return {
    b,
    terms,
    score: appeal(b, space / Math.max(1, housing), terms) + 10 * invitation,
    beds,
    shelter,
    crisis: flight(b, supply),
    distress,
    invitation,
  }
}
type Site = ReturnType<typeof profile>
function reason(source: Site, target: Site, hiring: number) {
  if (source.distress > 0.4) return '生活難による集団移住'
  const wages = target.terms.wages - source.terms.wages
  const living = target.terms.living - source.terms.living
  const jobs =
    25 *
      (clamp((target.b.labor?.vacancyRate ?? 0) * 6, 1) -
        clamp((source.b.labor?.vacancyRate ?? 0) * 6, 1)) +
    44 *
      ((source.b.labor?.unemployment ?? 0) -
        (target.b.labor?.unemployment ?? 0))
  if (Math.max(wages, living) > Math.max(2, jobs, hiring * 10))
    return wages > living ? '実質手取り賃金の差' : '生活水準の差'
  if (hiring > 0.3) return '人手不足による移住者の募集'
  if (
    (source.b.labor?.unemployment ?? 0) >
    (target.b.labor?.unemployment ?? 0) + 0.03
  )
    return '雇用環境の差'
  return (target.b.labor?.vacancyRate ?? 0) > 0.04
    ? '求人の多さ'
    : '生活・居住条件の差'
}
export function crossBorder(
  w: World,
  from: Base,
  to: Base,
  invitation: number,
) {
  const a = from.ownerId,
    b = to.ownerId
  if (a === b) return 1
  const relation = w.relations[relationKey(a, b)] ?? 0
  if (
    relation < -20 ||
    w.wars.some(
      (v) =>
        (v.attacker === a && v.defender === b) ||
        (v.attacker === b && v.defender === a),
    )
  )
    return 0
  const host = w.factions[b]
  if (host.overlordId === a || w.factions[a].overlordId === b) return 0.9
  return clamp(
    0.31 +
      0.32 * invitation +
      relation * 0.003 +
      host.values.trade * 0.002 +
      host.values.welfare * 0.001 -
      host.values.military * 0.001,
    0.98,
    0.08,
  )
}
export function move(w: World, a: Base, b: Base, n: number) {
  const group: Pick<
    Ship,
    'kind' | 'passengers' | 'credentials' | 'originId' | 'travel' | 'passengerCultures'
  > = { kind: 'cargo', passengers: n, originId: a.id, travel: 'migration' }
  boardSkills(a, group)
  if (a.households && b.households) {
    const fraction = n / a.population
    for (let i = 0; i < a.households.groups.length; i++) {
      const src = a.households.groups[i],
        dst = b.households.groups[i]
      const cash = src.savings * fraction
      src.savings -= cash
      dst.savings += cash
      moveFundUnits(src, dst, fraction)
    }
    redistributeEmptyGroups(b.households, false)
  }
  directMigration(w, a, b, n)
  a.population -= n
  b.population += n
  if (a.demography) a.demography.outgoing += n
  if (b.demography) b.demography.incoming += n
  landSkills(w, b, group)
  syncCultures(w, a)
  syncCultures(w, b)
}
// Freeze opportunities for one month. Process the strongest destinations
// first so nobody travels twice. Reserve capacity immediately for each move.
export function migrate(w: World) {
  const grouped = new Map<string, Base[]>()
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.demography?.groundMove) b.demography.groundMove = undefined
    if (
      b.unmanned ||
      b.blockade ||
      b.ring ||
      b.kind === 'station' ||
      b.population < 1 ||
      (b.population < 100 &&
        (b.kind !== 'city' || (b.basicCoverage ?? 1) >= 0.82)) ||
      b.status === 'abandoned' ||
      b.status === 'evacuating' ||
      (b.kind === 'colony' && b.status !== 'stable')
    )
      continue
    const group = grouped.get(b.bodyId) ?? []
    group.push(b)
    grouped.set(b.bodyId, group)
  }
  // Incoming passengers and tourists returning home already hold a bed.
  const reserved = new Map<string, number>()
  function reserve(id: string | undefined, n: number) {
    if (id) reserved.set(id, (reserved.get(id) ?? 0) + n)
  }
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    if (!s.travel) continue
    if (s.route && s.travel !== 'return') reserve(s.targetId, s.passengers)
    if (s.travel !== 'migration') reserve(s.passengerHomeId ?? s.originId, s.passengers)
  }
  if (engine?.world) return migrateLedger(engine.world, w, grouped, reserved)
  for (const group of grouped.values()) {
    if (group.length < 2) continue
    const sites = group.map((b) => profile(w, b))
    for (const site of sites) {
      const booked = reserved.get(site.b.id) ?? 0
      site.beds = Math.max(0, site.beds - booked)
      site.shelter = Math.max(0, site.shelter - booked)
    }
    // Emergency departures come last, after potential hosts have moved.
    // Crisis sites cannot receive residents and relay them in the same turn.
    sites.sort(
      (a, b) =>
        Number(a.crisis > 0) - Number(b.crisis > 0) ||
        b.crisis - a.crisis ||
        b.score - a.score,
    )
    // Preserve score order while removing exhausted hosts. An emergency
    // may still use shelter even after every job has been filled.
    const vacancies = new Set(sites.filter(s => !s.crisis && s.beds >= 1))
    const refuges = sites.some(s => s.crisis)
      ? new Set(sites.filter(s => !s.crisis && (s.beds >= 1 || s.shelter > 0)))
      : undefined
    const changed = new Set<Base>()
    for (const source of sites) {
      const a = source.b
      if (a.population < 100 && !source.crisis) continue
      let best: Site | undefined,
        utility = 0,
        rescue = 0
      const destinations = source.crisis ? refuges! : vacancies
      let reviewed = 0
      for (const target of destinations) {
        // A refuge can be preferable even when its wage premium is lower.
        const ceiling = target.score - source.score - 2
        if (!source.crisis && ceiling <= utility) break
        const access = crossBorder(w, a, target.b, target.invitation)
        const gain = access * (ceiling - (1 - access) * 6)
        // Prefer a large, reachable refuge to a pay premium at a site
        // without food. Retain ordinary migration if no refuge is open.
        const safe =
          source.crisis && access
            ? Math.min(
                target.shelter,
                Math.max(
                  1,
                  Math.floor(a.population * 0.02 * source.crisis * access),
                ),
              )
            : 0
        if (safe > rescue || (!rescue && target.beds > 0 && gain > utility)) {
          utility = gain
          best = target
          rescue = safe
        }
        // Count reachable offers only. A closed border cannot crowd out
        // a lower-ranked domestic destination. Refuges are never capped.
        if (!source.crisis && access && ++reviewed === 8) break
      }
      if (!best) continue
      const hiring = Math.max(0, best.invitation - source.invitation)
      const mobile = clamp((a.labor?.unemployment ?? 0) / 0.1, 1)
      const rate =
        clamp(utility / 38, 1) *
        (0.00033 +
          0.0028 * source.distress +
          0.0009 * hiring * (0.25 + 0.75 * mobile))
      const ordinary = Math.min(best.beds, Math.floor(a.population * rate))
      const n = Math.max(rescue, ordinary)
      if (n < 1) continue
      const b = best.b
      relocate(
        w,
        a,
        b,
        n,
        rescue > ordinary ? causes[0] : reason(source, best, hiring),
        source.distress,
        changed,
      )
      best.beds = Math.max(0, best.beds - n)
      best.shelter = Math.max(0, best.shelter - n)
      if (best.beds < 1) {
        vacancies.delete(best)
        if (!best.shelter) refuges?.delete(best)
      }
    }
    for (const b of changed) residentsChanged(b, w.factions[b.ownerId])
  }
}

const causes = [
  '生活物資不足による緊急移住',
  '生活難による集団移住',
  '実質手取り賃金の差',
  '生活水準の差',
  '人手不足による移住者の募集',
  '雇用環境の差',
  '求人の多さ',
  '生活・居住条件の差',
]

function relocate(
  w: World,
  a: Base,
  b: Base,
  n: number,
  cause: string,
  distress: number,
  changed: Set<Base>,
) {
  if (engine?.world) {
    transferCultures(a, b, n)
    directMigration(w, a, b, n)
  } else move(w, a, b, n)
  if (a.demography) a.demography.groundMove = { to: b.id, people: n, cause }
  changed.add(a)
  changed.add(b)
  if (distress > 0.4 && (w.day - START_DAY) % 360 === 0)
    record(
      w,
      'migration',
      a.name +
        'から' +
        b.name +
        'へ集団移住（直近30日で' +
        n.toLocaleString('ja-JP') +
        '人）',
      [a.ownerId, b.ownerId, a.id, b.id],
      b.bodyId,
    )
}

// All bodies share one foreign relations table. Each body has its own
// destination order and housing ledger. The input is frozen for this month.
function migrateLedger(
  live: ReturnType<typeof liveWorld>,
  w: World,
  grouped: Map<string, Base[]>,
  reserved: Map<string, number>,
) {
  const groups = Array.from(grouped.values()).filter((g) => g.length > 1)
  if (!groups.length) return
  const width = 35
  const owners = new Map<string, number>()
  let words = 0
  const accounts = groups.map((group) => {
    const book = residentBook(w, group)
    words += 1 + (width + 1) * group.length + book.words
    for (const b of group)
      if (!owners.has(b.ownerId)) owners.set(b.ownerId, owners.size)
    return book
  })
  const atWar = new Set(w.wars.map((v) => relationKey(v.attacker, v.defender)))
  const header = 1 + owners.size * (5 + owners.size)
  const data = live.ledger(84, header + words, (row) => {
    let i = 0
    row[i++] = owners.size
    for (const id of owners.keys()) {
      const f = w.factions[id]
      row[i++] = f.values.trade
      row[i++] = f.values.autonomy
      row[i++] = f.values.military
      row[i++] = f.values.welfare
      row[i++] = f.overlordId ? (owners.get(f.overlordId) ?? -1) : -1
    }
    for (const a of owners.keys())
      for (const b of owners.keys()) {
        const key = relationKey(a, b)
        row[i++] = atWar.has(key) ? -100 : (w.relations[key] ?? 0)
      }
    for (const [index, group] of groups.entries()) {
      row[i++] = group.length
      for (const b of group) {
        const terms = opportunities(b)
        row[i++] = owners.get(b.ownerId)!
        row[i++] = Number(b.kind === 'city')
        row[i++] = b.population
        row[i++] = usableCapacity(b, w.factions[b.ownerId])
        row[i++] = b.visitors ?? 0
        row[i++] = b.labor?.vacancyRate ?? 0
        row[i++] = b.labor?.unemployment ?? 0
        row[i++] = b.unrest
        row[i++] = b.households?.hardship ?? 0
        row[i++] = b.basicCoverage ?? 1
        row[i++] = b.demography?.laborPressure ?? 0
        row[i++] = b.stock.water
        row[i++] = b.reserves.water
        row[i++] = foodCover(b)
        row[i++] = b.stock.energy
        row[i++] = b.reserves.energy
        row[i++] = b.damage
        row[i++] = terms.living
        row[i++] = terms.wages
        row[i++] = b.housing?.burden ?? 0
        row[i++] = b.households?.poverty ?? 0
        row[i++] = Number(!!b.institutions?.safety)
        row[i++] = serviceAccess(b, '保育')
        row[i++] = serviceAccess(b, '介護')
        row[i++] = Number(!!b.institutions?.autonomy)
        row[i++] = reserved.get(b.id) ?? 0
        i += 9
      }
      i += group.length
      accounts[index].write(row, i)
      i += accounts[index].words
    }
  })
  // Resident updates can run other ledgers. Retain only the ordered moves,
  // never a scratch view, before recording history and replanning.
  let i = header
  const plans = groups.map((group, index) => {
    const plan: {
      a: Base
      b: Base
      n: number
      cause: string
      distress: number
    }[] = []
    const start = ++i
    i += group.length * width
    for (let j = 0; j < group.length; j++) {
      const source = data[i++]
      const k = start + source * width
      if (data[k + 33] > 0)
        plan.push({
          a: group[source],
          b: group[data[k + 32]],
          n: data[k + 33],
          cause: causes[data[k + 34]],
          distress: data[k + 26],
        })
    }
    accounts[index].read(data, i)
    i += accounts[index].words
    return plan
  })
  const changed = new Set<Base>()
  for (const plan of plans)
    for (const { a, b, n, cause, distress } of plan)
      relocate(w, a, b, n, cause, distress, changed)
  resettle(live, w, changed)
}
