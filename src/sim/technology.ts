import type { Base, Faction, Tech, World } from './types'
import { record, relationKey, techs, techNames } from './core'
import {
  designStep,
  stepsPerTier,
  totalStudies,
  catalog,
  paths,
  tree,
  tracks,
  type Node,
  type Track,
} from '../data/technology'
export { tree }
type Levels = Faction['tech']
type Diffusion = { node: string; source: string; channel: string; gain: number }
type License = { source: string; level: number; until: number; fee: number }
export type Knowledge = {
  // Completed study count on each path. Licenses never advance these counts.
  support?: number
  shortfall?: number
  upkeep?: number
  lost?: number
  peakFunding?: number
  count: Levels
  levels: Levels
  partial: Record<string, number>
  spread: Partial<Record<Track, Diffusion>>
  reason: string
  rate: number
  capacity: number
  licenses: Partial<Record<Tech, License>>
  received: number
  paid: number
  immigrants?: Record<string, number>
  proof: Partial<Record<Tech, number>>
}
export const completed = (level: number) => 1 + (level - 1) * stepsPerTier
export const owned = (k: Knowledge, t: Tech) =>
  1 + Math.floor((k.count[t] - 1) / stepsPerTier)
export function initKnowledge(f: Faction) {
  if (f.knowledge) return f.knowledge
  const count = { ...f.tech }
  for (const t of techs) count[t] = completed(f.tech[t])
  const k: Knowledge = {
    count,
    levels: { ...f.tech },
    partial: {},
    spread: {},
    licenses: {},
    reason: '研究課題を選定中',
    rate: 0,
    capacity: 0,
    received: 0,
    paid: 0,
    proof: {},
  }
  return (f.knowledge = k)
}
export function inheritKnowledge(child: Faction, b: Base, parent: Faction) {
  const k = initKnowledge(child)
  for (const t of techs) {
    let level = 1
    for (const name in b.equipment)
      level = Math.max(
        level,
        Math.min(parent.tech[t], b.equipment[name].levels[t]),
      )
    // Carry local skills, but not foreign licensing contracts or unfinished work.
    if (!b.equipment) level = parent.tech[t]
    child.tech[t] = k.levels[t] = level
    k.count[t] = completed(level)
  }
  child.research = 0
}
export function missing(f: Faction, t: Tech) {
  const k = f.knowledge,
    level = k ? owned(k, t) : f.tech[t]
  return tree[t].needs.filter((x) => (k ? owned(k, x) : f.tech[x]) < level)
}
export function nextNode(f: Faction, t: Tech): Node | undefined {
  return paths[t][f.knowledge?.count[t] ?? completed(f.tech[t])]
}
const costFactor = [1, 1, 1, 1.65, 3.4, 6.5]
export function studyCost(k: Knowledge, node: Node) {
  if (node.tier <= 2) return node.cost
  let behind = 0
  for (const t of techs)
    behind += Math.max(0, completed(node.tier - 1) - k.count[t])
  return (
    node.cost *
    costFactor[node.tier] *
    (1 + behind / (techs.length * (node.tier - 2) * stepsPerTier))
  )
}
function priorities(w: World, f: Faction, homes: Base[]) {
  let power = 0,
    water = 0,
    metal = 0,
    fuel = 0,
    loss = 0,
    frontier = 0,
    residents = 0,
    healthBurden = 0,
    tight = 0
  for (const b of homes) {
    if (b.status === 'abandoned') continue
    if (b.population && !b.unmanned) {
      const m = b.serviceMarket?.医療
      const unmet = m?.need ? 1 - m.served / m.need : 0
      const ageing = Math.max(0, (b.demography?.elder ?? 0) - 0.15)
      healthBurden += b.population * (ageing * 12 + unmet * 1.4)
      residents += b.population
    }
    const shortage = (r: 'energy' | 'water' | 'metal' | 'fuel' | 'food') =>
      Math.max(0, 1 - b.stock[r] / Math.max(0.001, b.reserves[r]))
    power = Math.max(power, shortage('energy'))
    water = Math.max(water, shortage('water'), shortage('food'))
    metal = Math.max(metal, shortage('metal'))
    fuel = Math.max(fuel, shortage('fuel'))
    loss = Math.max(loss, b.damage)
    if (!b.unmanned && b.bodyId !== 'earth') frontier = 1
    if (b.labor && b.labor.unemployment < 0.025) tight = 1
  }
  const v = f.values,
    war = w.wars.some((a) => a.attacker === f.id || a.defender === f.id)
  const weights: Record<Tech, [number, string]> = {
    propulsion: [1 + v.expansion / 80 + fuel, '航続性能と燃料費'],
    life: [
      0.8 + 2 * water + 0.8 * frontier + v.expansion / 115,
      '水・食料の安定供給',
    ],
    mining: [1 + 2 * metal + v.expansion / 145, '原料調達と鉱石の自給'],
    energy: [1 + 3 * power, '電力供給の安定化'],
    automation: [0.6 + v.autonomy / 115 + tight * 0.65, '労働力の確保と省人化'],
    weapons: [
      v.military / 65 + (war ? 2 : 0),
      war ? '交戦中の戦力確保' : '防衛力の強化',
    ],
    medicine: [
      0.55 + frontier * 0.8 + loss + healthBurden / Math.max(1, residents),
      healthBurden > residents * 0.5
        ? '高齢化・未受診への対応'
        : '住民の健康維持',
    ],
    navigation: [0.7 + v.trade / 110 + fuel * 0.5, '航路の安全性と燃費'],
    terraform: [0.7 + frontier + loss, '居住圏の拡大'],
    shipbuilding: [0.7 + v.trade / 85 + loss, '輸送需要と造船費'],
  }
  return weights
}
export function selectProject(w: World, f: Faction, homes: Base[]) {
  const k = initKnowledge(f),
    weights = priorities(w, f, homes)
  let best: Tech | undefined,
    max = -1
  for (const t of techs) {
    const n = nextNode(f, t)
    if (!n || missing(f, t).length) continue
    const value =
      (weights[t][0] + n.step * (1.17 / designStep) + (k.partial[n.id] ?? 0)) /
      (studyCost(k, n) * (1 + 0.23 * (n.tier - 2)))
    if (value > max) {
      max = value
      best = t
    }
  }
  k.reason = best
    ? weights[best][1] + 'を優先 · ' + techNames[best]
    : '全研究を完了'
  return best
}
function complete(w: World, f: Faction, t: Tech, source?: string) {
  const k = f.knowledge!,
    n = nextNode(f, t)
  if (!n) return
  k.count[t]++
  delete k.partial[n.id]
  if (n.step !== designStep) return
  k.levels[t] = n.tier
  delete k.licenses[t]
  if (f.tech[t] < n.tier) k.proof[t] = 0
  const first =
    !source &&
    !Object.values(w.factions).some(
      (other) =>
        other !== f && other.knowledge && owned(other.knowledge, t) >= n.tier,
    )
  record(
    w,
    'tech',
    (first ? '世界初 ・ ' : '') +
      f.name +
      'が' +
      n.title +
      (source ? 'を' + w.factions[source].name + 'から習得' : 'を発見'),
    source ? [f.id, source] : [f.id],
    w.bases[f.capitalId]?.bodyId,
  )
}
export function insight(w: World, f: Faction, t: Tech) {
  const k = initKnowledge(f)
  if (owned(k, t) >= 5) return false
  const next = nextNode(f, t)!
  delete k.partial[next.id]
  k.count[t] = completed(next.tier) - 1
  complete(w, f, t)
  if (f.project === t) {
    delete f.project
    f.research = 0
  }
  return true
}
// Research and defence clauses are activated by mutual trust and the
// negotiated trade tier. Migration is directional, unlike a bilateral pact.
export function knowledgeLink(
  w: World,
  f: Faction,
  other: Faction,
  track: Track,
) {
  const id = other.id,
    key = relationKey(id, f.id),
    trust = w.relations[key] ?? 0
  if (
    trust < -45 ||
    w.wars.some((x) => relationKey(x.attacker, x.defender) === key)
  )
    return
  if (f.overlordId === id || other.overlordId === f.id) return '宗属交流'
  if ((f.knowledge?.immigrants?.[id] ?? 0) >= w.day) return '技術者移民'
  const treaty = w.treaties?.[key]?.level ?? 0
  if (track === '軍事')
    return trust >= 72 && treaty >= 2 ? '共同防衛研究' : undefined
  if (trust >= 50 && treaty > 0) return '共同研究協定'
  if ((f.bilateral?.[id] ?? 0) > 1e-6) return '通商'
}
function diffusion(w: World, f: Faction, absorb: number) {
  const k = f.knowledge!
  k.spread = {}
  const eligible = techs.filter(
    (t) => t !== f.project && nextNode(f, t) && !missing(f, t).length,
  )
  if (!eligible.length) return
  // A node has the same cost for every exporting nation. Evaluate the
  // prerequisite surcharge once per candidate rather than per partner.
  const candidates = eligible.map((t) => {
    const node = nextNode(f, t)!
    return { t, node, cost: studyCost(k, node) }
  })
  for (const id in w.factions) {
    const other = w.factions[id]
    if (other === f || other.mergedInto) continue
    const civil = knowledgeLink(w, f, other, '生産')
    if (!civil) continue
    const military = knowledgeLink(w, f, other, '軍事')
    for (const { t, node: n, cost } of candidates) {
      if ((other.knowledge?.count[t] ?? completed(other.tech[t])) <= k.count[t])
        continue
      const channel = n.track === '軍事' ? military : civil
      if (!channel) continue
      const gain =
        (absorb *
          (channel === '宗属交流'
            ? 0.9
            : channel === '技術者移民'
              ? 0.8
              : channel === '通商'
                ? 0.38
                : 0.7)) /
        cost
      if (gain > (k.spread[n.track]?.gain ?? 0))
        k.spread[n.track] = { node: n.id, source: id, channel, gain }
    }
  }
  for (const track of tracks) {
    const item = k.spread[track]
    if (!item) continue
    const n = catalog[item.node],
      t = n.field
    const progress = (k.partial[n.id] = (k.partial[n.id] ?? 0) + item.gain)
    if (progress >= 1) {
      complete(w, f, t, item.source)
      delete k.spread[track]
      continue
    }
    // A term license can accelerate adoption while local staff finish learning.
    const seller = w.factions[item.source],
      a = f.budget,
      b = seller.budget
    if (
      progress < 0.12 ||
      n.step !== designStep ||
      k.licenses[t] ||
      !a ||
      !b ||
      item.channel === '通商'
    )
      continue
    const fee = Math.max(0, a.trend) * 0.00012
    if (fee <= 0 || a.reserves < fee * 5) continue
    a.reserves -= fee
    b.reserves += fee
    k.paid += fee
    initKnowledge(seller).received += fee
    k.licenses[t] = {
      source: seller.id,
      level: n.tier,
      until: w.day + 1080,
      fee,
    }
    k.levels[t] = n.tier
    record(
      w,
      'tech',
      f.name +
        'が' +
        seller.name +
        'から' +
        n.title +
        'の利用権を取得（1,080日）',
      [f.id, seller.id],
      w.bases[f.capitalId]?.bodyId,
    )
  }
}
// Monthly capacity targets, in full-time staff per worker and Cr per period.
export function requirements(tier: number) {
  const stage = Math.max(0, tier - 2)
  return {
    labs: 0.003 + stage * 0.0035,
    faculty: 0.0015 + stage * 0.002,
    spending: 0.0015 + stage * 0.0016,
  }
}
function maintain(w: World, f: Faction, head: number) {
  const k = f.knowledge!
  if (!head || !f.budget || f.budget.researchLimit == null) return
  const funding = (Math.max(0, f.budget.researchLimit) * 30) / 365.2425 / head
  const depth = techs.reduce((n, t) => n + k.count[t] - 1, 0) / totalStudies
  k.peakFunding = Math.max(funding, (k.peakFunding ?? 0) * 0.999)
  k.upkeep =
    (Math.max(depth * 0.0016, k.peakFunding * 0.32) * head * 365.2425) / 30
  const shortage =
    k.upkeep > 0 ? Math.max(0, 1 - f.budget.researchLimit / k.upkeep) : 0
  k.shortfall = Math.max(0, (k.shortfall ?? 0) + (shortage || -2))
  if (k.shortfall < 180 || !depth) return
  // Remove a leaf first so no remaining design loses a prerequisite.
  let t: Tech | undefined
  for (const key of techs) {
    if (k.count[key] <= 1 || (t && k.count[t] >= k.count[key])) continue
    const last = paths[key][k.count[key] - 1]
    if (
      last.step === designStep &&
      techs.some(
        (branch) =>
          tree[branch].needs.includes(key) &&
          k.count[branch] > completed(last.tier),
      )
    )
      continue
    t = key
  }
  if (!t) return
  const node = paths[t][k.count[t] - 1]
  const next = nextNode(f, t)
  if (next) delete k.partial[next.id]
  k.count[t]--
  k.levels[t] = Math.max(owned(k, t), k.licenses[t]?.level ?? 1)
  f.tech[t] = Math.min(f.tech[t], owned(k, t))
  delete k.proof[t]
  k.shortfall = 120
  k.lost = (k.lost ?? 0) + 1
  if (f.project === t || !f.project || missing(f, f.project).length) {
    delete f.project
    f.research = 0
  }
  record(
    w,
    'tech',
    f.name + 'が長期の研究予算不足で「' + node.title + '」を失伝',
    [f.id],
    w.bases[f.capitalId]?.bodyId,
  )
}
export function researchCapacity(f: Faction, homes: Base[]) {
  const k = initKnowledge(f)
  let faculty = 0,
    spent = 0,
    effective = 0,
    educated = 0,
    head = 0
  for (const b of homes) {
    const a = b.academy
    if (
      !a ||
      b.status === 'abandoned' ||
      b.status === 'evacuating' ||
      !b.population
    )
      continue
    head += a.force
    if (!b.stock.energy) continue
    effective += a.power * (1 + 0.05 * (b.institutions?.ai ?? 0))
    faculty += a.faculty * a.uptime
    spent += a.spent
    educated += a.force * a.education
  }
  const education = head ? educated / head : 0
  const potential =
    (Math.log10(1 + effective) / 6) * (1 + 0.12 * (f.bonuses['発明家'] ?? 0))
  k.capacity = 0.5 + education * 1.15
  const tier = (f.project && nextNode(f, f.project)?.tier) || 2
  const req = requirements(tier)
  const coverage = head
    ? Math.min(
        1,
        effective / (req.labs * head),
        faculty / (req.faculty * head),
        spent / (req.spending * head),
      )
    : 0
  k.support = tier <= 2 ? 1 : Math.sqrt(Math.max(0, coverage))
  k.rate = Math.min(k.capacity, potential) * k.support
  return { head, effective, education, potential }
}
export function research(w: World, f: Faction, homes: Base[]) {
  const { head, effective, education, potential } = researchCapacity(f, homes)
  const k = f.knowledge!
  maintain(w, f, head)
  if ((f.researchFreezeUntil ?? 0) > w.day) {
    k.rate = 0
    k.spread = {}
  }
  for (const t of techs) {
    const license = k.licenses[t]
    if (
      license &&
      (license.until <= w.day || w.factions[license.source]?.mergedInto)
    ) {
      delete k.licenses[t]
      k.levels[t] = owned(k, t)
    }
    if (k.proof[t] !== undefined && k.rate > 0) {
      const proof = (k.proof[t] = k.proof[t]! + Math.min(1, k.rate * 2))
      if (proof >= 2 + owned(k, t)) {
        f.tech[t] = owned(k, t)
        delete k.proof[t]
      }
    }
  }
  if (!f.project && techs.every((x) => k.count[x] === paths[x].length)) {
    k.spread = {}
    k.reason = '全研究を完了'
    f.research = 1
    return
  }
  if (!f.project || !nextNode(f, f.project) || missing(f, f.project).length) {
    f.project = selectProject(w, f, homes)
    if (f.project)
      f.research = Math.max(
        f.research,
        k.partial[nextNode(f, f.project)!.id] ?? 0,
      )
  }
  if (!f.project) {
    f.research = 1
    return
  }
  if (
    f.research < 0.5 &&
    (w.wars.some((a) => a.attacker === f.id || a.defender === f.id) ||
      homes.some(
        (b) => b.population && b.stock.energy < b.reserves.energy * 0.05,
      ))
  ) {
    const old = f.project
    const urgent = selectProject(w, f, homes)
    if (urgent && urgent !== old) {
      k.partial[nextNode(f, old)!.id] = f.research
      f.project = urgent
      f.research = k.partial[nextNode(f, urgent)!.id] ?? 0
    }
  }
  const t = f.project,
    n = nextNode(f, t)!
  if (head && effective && k.rate)
    diffusion(
      w,
      f,
      Math.min(
        1,
        (0.1 + education * 0.7 + Math.max(0, potential - k.capacity) * 0.55) *
          (k.support ?? 1),
      ),
    )
  if (!effective) return
  f.research += k.rate / studyCost(k, n)
  k.partial[n.id] = f.research
  if (f.research >= 1) {
    const extra = (f.research - 1) * studyCost(k, n)
    complete(w, f, t)
    f.project = selectProject(w, f, homes)
    const next = f.project && nextNode(f, f.project)
    f.research = next
      ? (k.partial[next.id] ?? 0) + extra / studyCost(k, next)
      : 1
  }
}
