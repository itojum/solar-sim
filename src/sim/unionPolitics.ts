import { exportWorld } from './branchLedger'
import { layOutWorld } from './shapes'
import { initialCultures } from '../data/cultures'
import { earthCountries, type EarthArea } from '../data/earthCountries'
import type { UnionLevel } from '../data/unionClauses'
import { influence } from './armistice'
import { baseIndex, invalidateBases } from './baseIndex'
import {
  clamp,
  newFaction,
  record,
  relationKey,
  roll,
  START_DAY,
  YEAR,
} from './core'
import { createCultureTree, cultureDistance } from './cultures'
import { infamyAt } from './diplomaticIncidents'
import { areaOf } from './interestRegions'
import { absorb } from './sovereignty'
import { initKnowledge } from './technology'
import { marketAccess } from './tradeAccess'
import type { World } from './types'
import { resolvePromotion, type PromotionMotion } from './unionPromotion'
import { depart } from './unionSuccession'
import {
  assessAdmission,
  electorate,
  validateUnions,
  type Union,
} from './unions'
import { participating } from './warOrders'

type Belonging = (country: string, region: string) => number
type TransferWar = (draft: World, old: string, heir: string) => boolean
type Decision = {
  day: number
  union: string
  countries: string[]
  result: string
  votes: { country: string; reason: string; weight: number }[]
}
type Review = {
  since: number
  progress: number
  years: number
  retryAfter?: number
  cap: UnionLevel
  cohesion: number
  support: number
  opposition?: number
  nextApplicant?: number
  // Sponsors of a live delegation proposal and the states seeking amendments.
  autonomy?: { affected: string[]; sponsors: [string, number][] }
}
export type CouncilBook = {
  day: number
  reviews: Record<string, Review>
  exchanges: Record<string, number>
  recent: Decision[]
  federations: {
    id: string
    day: number
    predecessors: string[]
    union: string
  }[]
}
const initial = new Map(
  earthCountries.map((c) => [c.id, [...new Set(c.cities.map((b) => b.area))]]),
)
export function homelands(w: World, id: string): EarthArea[] {
  const f = w.factions[id]
  const home = w.bases[f.capitalId]
  const area = home && areaOf(home)
  return (
    w.unionLedger?.homelands?.[id] ??
    initial.get(f.countryId ?? '') ??
    (area ? [area] : [])
  )
}

function remember(w: World, decision: Decision, announce: boolean) {
  const recent = w.unionLedger!.politics!.recent
  recent.push(decision)
  if (recent.length > 48) recent.shift()
  if (announce)
    record(
      w,
      'diplomacy',
      decision.union + '　' + decision.result,
      decision.countries,
    )
}

// Distance affects the ceiling only. Empty/unknown cultures may still
// cooperate or use the charter's single regional affiliation.
export function integrationCap(
  ids: readonly string[],
  distance: (a: string, b: string) => number,
  attachment?: (id: string) => number,
): UnionLevel {
  if (ids.length < 2) return 1
  const sums = ids.map(() => 0)
  for (let i = 0; i < ids.length; i++)
    for (let j = 0; j < i; j++) {
      const regional = attachment
        ? 100 - Math.min(attachment(ids[i]), attachment(ids[j]))
        : 100
      const d = Math.min(distance(ids[i], ids[j]), regional)
      sums[i] += d
      sums[j] += d
    }
  const d = Math.max(...sums) / (ids.length - 1)
  return d <= 20 ? 6 : d <= 30 ? 5 : d <= 40 ? 4 : d <= 55 ? 3 : 2
}

function relations(w: World, book: CouncilBook) {
  const tree = createCultureTree([
    ...initialCultures,
    ...(w.culturalEvolution?.nodes ?? []),
  ])
  const profiles = new Map<string, ReturnType<typeof tree.profile>>()
  const sites = baseIndex(w).byOwner
  const profile = (id: string) => {
    let result = profiles.get(id)
    if (!result) {
      result = tree.profile(
        (sites.get(id) ?? []).flatMap((b) =>
          b.cultures ? [b.cultures.people] : [],
        ),
      )
      profiles.set(id, result)
    }
    return result
  }
  // Twenty annual observations, one bit for a year of actual cooperation.
  const active = new Set<string>()
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto) continue
    const aid = f.knowledge?.aid
    if (
      aid &&
      aid.bonus > 0 &&
      ['共同研究協定', '共同防衛研究', '技術者移民'].includes(aid.channel) &&
      marketAccess(w, f.id, aid.source) === '通常通商'
    )
      active.add(relationKey(f.id, aid.source))
  }
  for (const key of new Set([...Object.keys(book.exchanges), ...active])) {
    const bits =
      (((book.exchanges[key] ?? 0) << 1) + Number(active.has(key))) & 0xfffff
    if (bits) book.exchanges[key] = bits
    else delete book.exchanges[key]
  }
  const cache = new Map<string, number>()
  return (a: string, b: string) => {
    const key = relationKey(a, b)
    const saved = cache.get(key)
    if (saved !== undefined) return saved
    let bonus = 0
    for (let years = book.exchanges[key] ?? 0; years; years &= years - 1)
      bonus++
    const raw = cultureDistance(profile(a), profile(b))
    const d = raw === undefined ? 100 : Math.max(0, raw - bonus)
    cache.set(key, d)
    return d
  }
}
function nationStats(w: World) {
  const gdp = new Map<string, number>(),
    pop = new Map<string, number>()
  for (const f of Object.values(w.factions))
    if (!f.mergedInto) gdp.set(f.id, Math.max(0, f.accounts?.gdp ?? 0))
  for (const b of baseIndex(w).all)
    pop.set(b.ownerId, (pop.get(b.ownerId) ?? 0) + b.population)
  return { gdp, pop }
}
function weighted(values: number[], weights: number[]) {
  const total = weights.reduce((n, x) => n + x, 0)
  return values.reduce(
    (n, x, i) => n + x * (total ? weights[i] / total : 1 / values.length),
    0,
  )
}

function admission(
  w: World,
  u: Union,
  members: string[],
  id: string,
  cap: (ids: readonly string[]) => UnionLevel,
) {
  const f = w.factions[id]
  const votes: Decision['votes'] = []
  const approved: string[] = []
  const badName = w.incidents
    ? 0.3 * Math.min(100, infamyAt(w.incidents, id, w.day))
    : 0
  let turnover = 0,
    netGain = 0,
    embargo = false
  const next = cap([...members, id])
  for (const m of members) {
    const key = relationKey(m, id)
    const relation = w.relations[key] ?? 0
    const eligible =
      marketAccess(w, m, id) === '通常通商' &&
      (w.incidents?.suspendedUntil[key] ?? 0) <= w.day
    if (!eligible) embargo = true
    const amount = f.bilateral?.[m] ?? 0
    const gain = w.treaties?.[key]?.sides[id]?.benefit ?? 0
    turnover += amount
    netGain += amount * (gain - 25)
    const score = clamp(
      55 +
        relation * 0.4 +
        Math.min(
          15,
          (amount / Math.max(1, w.factions[m].accounts?.gdp ?? 0)) * 300,
        ) -
        badName -
        3 * Math.max(0, u.level - next) -
        (eligible ? 0 : 20),
    )
    if (score >= 50) approved.push(m)
    votes.push({
      country: m,
      weight: 100 / members.length,
      reason:
        (score >= 50 ? '賛成' : '反対') +
        '　評価' +
        score.toFixed(1) +
        '・友好' +
        Math.round(relation) +
        '・悪名減点' +
        badName.toFixed(1),
    })
  }
  const customs = u.admission.includes('関税同盟')
  const canAdopt =
    !f.customsPartner &&
    (!customs || (!embargo && turnover > 0 && f.values.trade >= 40))
  const accepted = u.clauses.filter(
    (c) =>
      c.name !== '基本価値の尊重' ||
      (f.values.control <= 70 && f.values.welfare >= 35),
  )
  const outcome = assessAdmission(w.unionLedger!.unions, u.id, w.day, {
    country: id,
    homelands: homelands(w, id),
    approvedDiplomacy: !f.overlordId,
    affordable: !!f.budget && f.budget.reserves >= f.budget.spending / 12,
    accepted: accepted.map((c) => c.name),
    votes: approved,
    trade: { turnover, netGain, embargo },
    adoptsCustomsRules: canAdopt,
  })
  const result =
    f.name +
    'の加盟 ' +
    outcome.yes +
    '/' +
    members.length +
    '票（必要' +
    outcome.required +
    '票）、加入後上限Lv.' +
    next +
    '　' +
    (outcome.admitted ? '可決' : outcome.reasons.join('、'))
  remember(
    w,
    { day: w.day, union: u.name, countries: [id, ...members], result, votes },
    !!outcome.admitted,
  )
  if (outcome.admitted)
    w.unionLedger!.unions = w.unionLedger!.unions.map((entry) =>
      entry === u ? outcome.admitted! : entry,
    )
  return !!outcome.admitted
}

// One proposal per charter/year. A geographically eligible state can decline
// to apply. Rotate proposals so a blocked candidate never stalls other bids.
function apply(
  w: World,
  u: Union,
  members: string[],
  state: Review,
  cap: (ids: readonly string[]) => UnionLevel,
) {
  const prospective = Object.values(w.factions).filter((f) => {
    if (f.mergedInto || f.overlordId || members.includes(f.id)) return false
    if (u.homeRequirement && !homelands(w, f.id).includes(u.homeRequirement))
      return false
    const leave = u.members.findLast((m) => m.country === f.id)
    if (leave && (leave.until ?? Infinity) + 360 > w.day) return false
    const turnover = members.reduce((n, m) => n + (f.bilateral?.[m] ?? 0), 0)
    if (u.admission.some((a) => a !== '協力') && !(turnover > 0)) return false
    const support =
      members.reduce(
        (n, m) => n + (w.relations[relationKey(m, f.id)] ?? 0),
        0,
      ) / members.length
    return (
      support + f.values.trade * 0.2 - f.values.autonomy * 0.15 >=
      (u.clauses.some((c) => c.required && c.name === '停戦協議') ? 0 : 35)
    )
  })
  if (!prospective.length) return false
  const pos = (state.nextApplicant ?? 0) % prospective.length
  state.nextApplicant = pos + 1
  return admission(w, u, members, prospective[pos].id, cap)
}

function assess(
  w: World,
  u: Union,
  ids: readonly string[],
  pop: Map<string, number>,
  belonging?: Belonging,
) {
  const votes: Decision['votes'] = []
  const ballots = new Map<string, '賛成' | '離脱' | '修正要求'>()
  const approvals: number[] = []
  let backing = 0,
    cohesion = 0,
    war = false,
    solvent = true,
    benefits = true,
    economic = true
  for (const id of ids) {
    const f = w.factions[id]
    let trust = 0,
      inside = 0
    const total = Object.values(f.bilateral ?? {}).reduce(
      (sum, x) => sum + x,
      0,
    )
    for (const other of ids)
      if (other !== id) {
        const key = relationKey(id, other)
        const suspended = (w.incidents?.suspendedUntil[key] ?? 0) > w.day
        trust += suspended ? -100 : (w.relations[key] ?? 0)
        if (!suspended && marketAccess(w, id, other) === '通常通商')
          inside += f.bilateral?.[other] ?? 0
      }
    trust /= ids.length - 1
    const region =
      u.sharedRegion && belonging
        ? belonging(id, u.sharedRegion === '地球' ? 'earth' : u.sharedRegion)
        : 0
    const share = total ? inside / total : 0
    const cash = !!f.budget && f.budget.reserves >= f.budget.spending / 12
    const affinity = Math.max(clamp(50 + 0.5 * trust), region)
    const benefit = Math.min(15, share * 30)
    const approval = clamp(
      affinity +
        benefit -
        f.values.autonomy * u.level * 0.055 -
        (cash ? 0 : 20),
    )
    const vote =
      approval > 50 && !f.overlordId && cash
        ? '賛成'
        : approval < 35 && share < 0.1
          ? '離脱'
          : '修正要求'
    ballots.set(id, vote)
    if (vote === '賛成') backing++
    if (!cash) solvent = false
    if (!inside && !f.knowledge?.aid?.bonus) benefits = false
    if (share < 0.1 || !inside) economic = false
    if (w.wars.some((x) => participating(x, id))) war = true
    cohesion += affinity
    approvals.push(approval)
    votes.push({
      country: id,
      weight: 0,
      reason:
        vote +
        '　支持' +
        approval.toFixed(1) +
        '%・域内貿易' +
        (share * 100).toFixed(1) +
        '%・自治志向' +
        f.values.autonomy +
        (cash ? '' : '・拠出余力不足') +
        (f.overlordId ? '・外交権なし' : ''),
    })
  }
  return {
    votes,
    ballots,
    backing,
    war,
    solvent,
    benefits,
    economic,
    cohesion: cohesion / ids.length,
    support: weighted(
      approvals,
      ids.map((id) => pop.get(id) ?? 0),
    ),
  }
}

function eligible(
  result: ReturnType<typeof assess>,
  level: UnionLevel,
  age: number,
  years: number,
) {
  if (level === 6)
    return (
      !result.war &&
      age >= 30 * YEAR &&
      result.cohesion >= 90 &&
      result.support >= 75
    )
  if (level === 2) return years >= 2 && (result.economic || result.benefits)
  return (
    result.cohesion >= 60 &&
    result.benefits &&
    result.backing * 2 > result.ballots.size
  )
}

function council(
  w: World,
  u: Union,
  book: CouncilBook,
  stats: ReturnType<typeof nationStats>,
  distance: (a: string, b: string) => number,
  belonging?: Belonging,
  transferWar?: TransferWar,
) {
  const members = electorate(u, w.day)
  if (
    members.length < 2 ||
    u.level === 6 ||
    !u.clauses.some(
      (c) =>
        c.required &&
        c.since <= w.day &&
        c.until === undefined &&
        c.name !== '停戦',
    )
  )
    return false
  const region = u.sharedRegion === '地球' ? 'earth' : u.sharedRegion
  // Membership bids and post-withdrawal checks share the same snapshot.
  const ties = new Map<string, number>()
  const attachment =
    region && belonging
      ? (id: string) => {
          let value = ties.get(id)
          if (value === undefined) {
            value = belonging(id, region)
            ties.set(id, value)
          }
          return value
        }
      : undefined
  const cap = (ids: readonly string[]) =>
    integrationCap(ids, distance, attachment)
  const state: Review = (book.reviews[u.id] ??= {
    since: w.day,
    progress: 0,
    years: 0,
    cohesion: 0,
    support: 0,
    cap: 1,
  })
  const score = (ids: readonly string[]) =>
    assess(w, u, ids, stats.pop, attachment)
  const result = score(members)
  state.support = result.support
  state.cohesion = result.cohesion
  state.cap = cap(members)
  const level = (u.level + 1) as UnionLevel
  const age = w.day - state.since
  const staying = members.filter((id) => result.ballots.get(id) === '賛成')
  const sufficient =
    staying.length >= 2 && staying.length * 3 >= members.length * 2
  const canAdvance = state.cap >= level || (sufficient && cap(staying) >= level)
  state.years = result.benefits ? state.years + 1 : 0
  const ready = canAdvance && eligible(result, level, age, state.years)
  delete state.autonomy
  if (ready && level >= 3 && level <= 5)
    state.progress = Math.min(100, state.progress + 10)
  if (
    !ready ||
    w.day < (state.retryAfter ?? 0) ||
    (level === 6 ? roll(w) >= 0.01 : level >= 3 && state.progress < 100)
  ) {
    if (apply(w, u, members, state, cap)) {
      state.progress = state.years = 0
      state.cap = cap(
        electorate(
          w.unionLedger!.unions.find((x) => x.id === u.id)!,
          w.day,
        ),
      )
    } else if (
      ready &&
      level === 5 &&
      state.progress < 100 &&
      w.day >= (state.retryAfter ?? 0)
    ) {
      // Progressive joint authority is under discussion. A failed vote or
      // a routine economic proposal is not an autonomy demand.
      const affected = members.filter((id) => result.ballots.get(id) !== '賛成')
      if (affected.length) {
        const share = influence(members, stats.gdp, stats.pop, new Map())
        const sponsors: [string, number][] = []
        for (const id of staying) {
          const weight = share.get(id) ?? 0
          if (weight >= 30) sponsors.push([id, weight / 100])
        }
        if (sponsors.length) state.autonomy = { affected, sponsors }
      }
    }
    return false
  }
  const weights = influence(members, stats.gdp, stats.pop, new Map())
  for (const voter of result.votes) voter.weight = weights.get(voter.country)!
  const motion: PromotionMotion = {
    unionId: u.id,
    day: w.day,
    influence: weights,
    ballots: result.ballots,
  }
  const outcome = resolvePromotion(
    w.unionLedger!.unions,
    motion,
    (ids, next) => {
      const recheck = score(ids)
      return {
        distanceAllowed: cap(ids) >= next,
        conditionsMet: eligible(recheck, next, age, state.years),
        settlementFunded: recheck.solvent,
        delegationAllowed: !ids.some((id) => w.factions[id].overlordId),
        ratified: ids.filter((id) => recheck.ballots.get(id) === '賛成'),
      }
    },
  )
  state.progress = 0
  state.retryAfter = outcome.retryAfter
  state.opposition = outcome.opposition
  const decision = {
    day: w.day,
    union: u.name,
    countries: members,
    votes: result.votes,
    result:
      'Lv.' +
      level +
      ' ' +
      outcome.reason +
      '（反対影響力' +
      outcome.opposition.toFixed(1) +
      '）' +
      (outcome.withdrawn.length
        ? ' 離脱 ' +
          outcome.withdrawn.map((id) => w.factions[id].name).join('・')
        : ''),
  }
  if (outcome.approved) {
    if (level === 6) {
      const federal = outcome.unions.find((x) => x.id === u.id)!
      if (federate(w, federal, transferWar)) {
        remember(w, decision, true)
        return true
      }
      decision.result = '連邦化保留　移管条件を満たさず全員残留'
      state.retryAfter = w.day + Math.ceil(10 * YEAR)
    } else {
      w.unionLedger!.unions = outcome.unions
      state.since = w.day
      state.years = 0
      state.cap = cap(staying)
    }
  }
  remember(w, decision, true)
  return false
}

// Only a successful ratification creates a staging world. The input retains
// every object and RNG state on refusal. Other members' prior IDs survive.
export function federate(w: World, u: Union, transferWar?: TransferWar) {
  const ids = electorate(u, w.day)
  if (
    !w.unionLedger ||
    u.level !== 6 ||
    ids.length < 2 ||
    ids.some(
      (id) =>
        !w.factions[id] ||
        w.factions[id].mergedInto ||
        w.factions[id].overlordId,
    )
  )
    return false
  // Worker shops point to a live BranchLedger. Materialize the columns
  // before cloning so the successor can bind them to its own books.
  const draft = structuredClone(exportWorld(w))
  layOutWorld(draft)
  const ledger = draft.unionLedger!
  const origin = ledger.unions.find((x) => x.id === u.id)
  if (
    !origin ||
    origin.level !== 5 ||
    ids.some((id) => !electorate(origin, w.day).includes(id))
  )
    return false
  const lead = ids
    .map((id) => draft.factions[id])
    .sort((a, b) => (b.accounts?.gdp ?? 0) - (a.accounts?.gdp ?? 0))[0]
  const name = (u.sharedRegion ?? u.name) + '連邦'
  const heir = newFaction(draft, name, lead.capitalId, lead.color, lead)
  heir.parentId = undefined
  initKnowledge(heir)
  const regions = (ledger.homelands ??= {})
  regions[heir.id] = [...new Set(ids.flatMap((id) => homelands(w, id)))]
  // Close the founding charter and remove duplicate votes before
  // consolidating live accounts. The agreements of non-signatories survive.
  ledger.unions = ledger.unions.map((entry) =>
    entry === origin ? depart(u, w.day, new Set(ids)) : entry,
  )
  for (const id of ids) {
    const involved = draft.wars.some((x) => participating(x, id))
    absorb(draft, draft.factions[id], heir)
    if (involved && !transferWar?.(draft, id, heir.id)) return false
  }
  const book = (ledger.politics ??= newBook(w.day))
  book.federations.push({
    day: w.day,
    id: heir.id,
    predecessors: ids,
    union: u.id,
  })
  validateUnions(ledger.unions, w.day)
  record(
    draft,
    'diplomacy',
    name + '成立。旧加盟国の国庫・債務・領土・契約を継承',
    [heir.id, ...ids],
  )
  invalidateBases(w)
  Object.assign(w, draft)
  return true
}

function newBook(day: number): CouncilBook {
  return { day, reviews: {}, recent: [], exchanges: {}, federations: [] }
}
export function reviewUnionPolitics(
  w: World,
  belonging?: Belonging,
  transferWar?: TransferWar,
) {
  const ledger = w.unionLedger
  if (
    !ledger ||
    w.day <= START_DAY ||
    (w.day - START_DAY) % 360 ||
    ledger.politics?.day === w.day
  )
    return
  const book = (ledger.politics ??= newBook(w.day))
  book.day = w.day
  const distance = relations(w, book)
  const stats = nationStats(w)
  for (const u of ledger.unions) {
    if (
      u.id.startsWith('counter-') ||
      u.id.startsWith('arms-') ||
      u.id.startsWith('truce-')
    )
      continue
    // A federation replaces the world, invalidating all remaining references.
    if (council(w, u, book, stats, distance, belonging, transferWar)) break
  }
}
