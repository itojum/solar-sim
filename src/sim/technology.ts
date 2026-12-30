import { engine as wasm } from '../wasm/engine'
import { layOutKnowledge } from './shapes'
import { axes, type Axis } from '../data/values'
import type { Base, Faction, Tech, Values, World } from './types'
import { record, relationKey, techs, techNames } from './core'
import {
  designStep,
  stepsPerTier,
  totalStudies,
  paths,
  tree,
  type Node,
  type Track,
  eraOf,
  levelIn,
  maxLevel,
} from '../data/technology'
export { tree }
type Levels = Faction['tech']
// Bonus is the share added to the country's own research speed.
type Aid = { node: string; source: string; channel: string; bonus: number }
export type Knowledge = {
  // Completed study count on each path.
  support?: number
  shortfall?: number
  upkeep?: number
  lost?: number
  peakFunding?: number
  count: Levels
  levels: Levels
  partial: Record<string, number>
  aid?: Aid
  reason: string
  rate: number
  capacity: number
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
  const k = layOutKnowledge({
    count,
    levels: { ...f.tech },
    partial: {},
    reason: '研究課題を選定中',
    rate: 0,
    capacity: 0,
    proof: {},
  })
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
    // Carry local skills, but not unfinished work.
    if (!b.equipment) level = parent.tech[t]
    child.tech[t] = k.levels[t] = level
    k.count[t] = completed(level)
  }
  child.research = 0
}
export function missing(f: Faction, t: Tech) {
  const k = f.knowledge,
    level = k ? owned(k, t) : f.tech[t]
  const era = eraOf(t, Math.min(level + 1, maxLevel(t))) - 1
  return tree[t].needs.filter(
    (x) => (k ? owned(k, x) : f.tech[x]) < levelIn(x, era),
  )
}
export function nextNode(f: Faction, t: Tech): Node | undefined {
  return paths[t][f.knowledge?.count[t] ?? completed(f.tech[t])]
}
const costFactor = [1, 1, 1, 1.65, 3.4, 6.5]
export function studyCost(k: Knowledge, node: Node) {
  if (node.era <= 2) return node.cost
  let behind = 0
  for (const t of techs) {
    const expected = completed(levelIn(t, node.era - 1))
    behind += Math.max(0, expected - k.count[t]) / (expected - 1)
  }
  return node.cost * costFactor[node.era] * (1 + behind / techs.length)
}
// What each character likes to study, as shares of its leaning on the national
// values. A minus sign means the opposite trait. Shares add up to one.
const tastes: Record<Tech, Partial<Record<Axis, number>>> = {
  propulsion: { expansion: 0.7, caution: -0.3 },
  life: { welfare: 0.4, expansion: 0.3, caution: 0.3 },
  mining: { trade: -0.6, expansion: 0.4 },
  energy: { autonomy: 0.5, caution: 0.5 },
  automation: { science: 0.6, welfare: -0.4 },
  weapons: { military: 0.8, control: 0.2 },
  medicine: { welfare: 0.8, expansion: -0.2 },
  navigation: { trade: 0.6, caution: 0.4 },
  terraform: { expansion: 0.8, caution: -0.2 },
  shipbuilding: { trade: 0.6, military: 0.4 },
}
// Multiplier on interest in a field, from half to twice, and the trait that
// raises it most. A balanced character has no preference.
export function researchTaste(values: Values, t: Tech) {
  let lean = 0,
    most = 0,
    trait = ''
  for (const key in tastes[t]) {
    const axis = key as Axis
    const part = (tastes[t][axis]! * (values[axis] - 50)) / 50
    lean += part
    if (part > most) {
      most = part
      trait = axes[axis][values[axis] > 50 ? 'high' : 'low']
    }
  }
  return { factor: 2 ** lean, trait: lean > 0.2 ? trait : '' }
}
// Generation each study has reached, counting the part of it already done.
const stage: Record<string, number> = {}
for (const t of techs)
  for (const n of paths[t]) {
    const peers = paths[t].filter((x) => x.era === n.era)
    stage[n.id] = n.era + peers.indexOf(n) / peers.length
  }
// Nations keep their fields level. Within a generation of the leading field,
// need and character decide. Interest in a field further behind doubles for
// every half generation, so a preference never abandons the rest.
function balance(f: Faction) {
  const reached = techs.map((t) => {
    const n = nextNode(f, t)
    return n ? stage[n.id] : 6
  })
  const lead = Math.max(...reached)
  return reached.map((x) => 4 ** Math.max(0, lead - 1 - x))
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
  const war = w.wars.some((a) => a.attacker === f.id || a.defender === f.id)
  // Standing interest, which character scales, then the present emergency,
  // which weighs the same on every nation.
  const needs: Record<Tech, [number, number, string]> = {
    propulsion: [1.6, fuel, '航続性能と燃料費'],
    life: [1.2 + 0.8 * frontier, 2 * water, '水・食料の安定供給'],
    mining: [1.35, 2 * metal, '原料調達と鉱石の自給'],
    energy: [1, 3 * power, '電力供給の安定化'],
    automation: [1.05, tight * 0.65, '労働力の確保と省人化'],
    weapons: [0.75, war ? 2 : 0, war ? '交戦中の戦力確保' : '防衛力の強化'],
    medicine: [
      0.55 + frontier * 0.8,
      loss + healthBurden / Math.max(1, residents),
      healthBurden > residents * 0.5
        ? '高齢化・未受診への対応'
        : '住民の健康維持',
    ],
    navigation: [1.15, fuel * 0.5, '航路の安全性と燃費'],
    terraform: [0.7 + frontier, loss, '居住圏の拡大'],
    shipbuilding: [1.3, loss, '輸送需要と造船費'],
  }
  const weights = {} as Record<Tech, { weight: number; reason: string }>
  const level = balance(f)
  for (const [i, t] of techs.entries()) {
    const [standing, urgent, reason] = needs[t]
    const { factor, trait } = researchTaste(f.values, t)
    weights[t] = {
      weight: standing * factor * level[i] + urgent,
      reason: reason + 'を優先' + (trait && '（' + trait + 'の国柄）'),
    }
  }
  return weights
}
// Interest added by the time only the design is left. Studies bring nothing
// until then, so a generation once begun is usually carried through.
const finishing = 2.4
export function selectProject(w: World, f: Faction, homes: Base[]) {
  const k = initKnowledge(f),
    weights = priorities(w, f, homes)
  // Traditional nations wait longer before they turn to a new generation.
  const hesitation = 0.23 + (50 - f.values.science) * 0.003
  let best: Tech | undefined,
    max = -1
  if (wasm?.world) {
    const eligible: Tech[] = []
    const rows = [f.values.science, designStep]
    for (const t of techs) {
      const n = nextNode(f, t)
      if (!n || missing(f, t).length) continue
      eligible.push(t)
      rows.push(
        weights[t].weight,
        n.step,
        k.partial[n.id] ?? 0,
        studyCost(k, n),
        n.era,
      )
    }
    best = eligible[wasm.world.run(28, rows, 1)[0]]
  } else
    for (const t of techs) {
      const n = nextNode(f, t)
      if (!n || missing(f, t).length) continue
      const value =
        (weights[t].weight +
          n.step * (finishing / designStep) +
          (k.partial[n.id] ?? 0)) /
        (studyCost(k, n) * (1 + hesitation * (n.era - 2)))
      if (value > max) {
        max = value
        best = t
      }
    }
  k.reason = best
    ? weights[best].reason + ' · ' + techNames[best]
    : '全研究を完了'
  return best
}
function complete(w: World, f: Faction, t: Tech) {
  const k = f.knowledge!,
    n = nextNode(f, t)
  if (!n) return
  k.count[t]++
  delete k.partial[n.id]
  if (n.step !== designStep) return
  k.levels[t] = n.tier
  if (f.tech[t] < n.tier) k.proof[t] = 0
  const first = !Object.values(w.factions).some(
    (other) =>
      other !== f && other.knowledge && owned(other.knowledge, t) >= n.tier,
  )
  record(
    w,
    'tech',
    (first ? '世界初 ・ ' : '') + f.name + 'が' + n.title + 'を発見',
    [f.id],
    w.bases[f.capitalId]?.bodyId,
  )
}
export function insight(w: World, f: Faction, t: Tech) {
  const k = initKnowledge(f)
  if (owned(k, t) >= maxLevel(t)) return false
  const next = nextNode(f, t)!
  delete k.partial[next.id]
  k.count[t] = completed(next.tier) - 1
  complete(w, f, t)
  if (f.project === t) {
    f.project = undefined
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
// Partners who already know the subject under study make a country's own work
// faster. Nothing is learned in fields it does not research itself, so the
// date of each discovery still depends on its own laboratories and choices.
const teaching: Record<string, number> = {
  宗属交流: 0.9,
  技術者移民: 0.8,
  共同研究協定: 0.7,
  共同防衛研究: 0.7,
  通商: 0.38,
}
function findAid(w: World, f: Faction, n: Node, absorb: number) {
  const k = f.knowledge!
  let best: Aid | undefined
  for (const id in w.factions) {
    const other = w.factions[id]
    if (other === f || other.mergedInto) continue
    const known =
      other.knowledge?.count[n.field] ?? completed(other.tech[n.field])
    if (known <= k.count[n.field]) continue
    const channel = knowledgeLink(w, f, other, n.track)
    if (!channel) continue
    const bonus = absorb * teaching[channel]
    if (bonus > (best?.bonus ?? 0))
      best = { node: n.id, source: id, channel, bonus }
  }
  return best
}
export const researchSpeed = (k: Knowledge) =>
  k.rate * (1 + (k.aid?.bonus ?? 0))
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
  if (wasm?.world) {
    const out = wasm.world.run(
      29,
      [
        head,
        f.budget.researchLimit,
        depth,
        k.peakFunding ?? 0,
        k.shortfall ?? 0,
      ],
      3,
    )
    k.peakFunding = out[0]
    k.upkeep = out[1]
    k.shortfall = out[2]
  } else {
    k.peakFunding = Math.max(funding, (k.peakFunding ?? 0) * 0.999)
    k.upkeep =
      (Math.max(depth * 0.0016, k.peakFunding * 0.32) * head * 365.2425) / 30
    const shortage =
      k.upkeep > 0 ? Math.max(0, 1 - f.budget.researchLimit / k.upkeep) : 0
    k.shortfall = Math.max(0, (k.shortfall ?? 0) + (shortage || -2))
  }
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
          levelIn(key, paths[branch][k.count[branch] - 1].era - 1) >= last.tier,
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
  k.levels[t] = owned(k, t)
  f.tech[t] = Math.min(f.tech[t], owned(k, t))
  delete k.proof[t]
  k.shortfall = 120
  k.lost = (k.lost ?? 0) + 1
  if (f.project === t || !f.project || missing(f, f.project).length) {
    f.project = undefined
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
  const live = wasm?.world
  if (live) {
    const tier = (f.project && nextNode(f, f.project)?.era) || 2
    const rows = [tier, f.bonuses['発明家'] ?? 0, 0, 0, 0, 0, 0]
    const flush = () => {
      const out = live.run(27, rows, 10)
      rows.length = 2
      rows.push(...out.subarray(0, 5))
      return out
    }
    for (const b of homes) {
      const a = b.academy
      if (
        !a ||
        b.status === 'abandoned' ||
        b.status === 'evacuating' ||
        !b.population
      )
        continue
      if (rows.length + 6 > 4096) flush()
      if (!b.stock.energy) rows.push(a.force, 0, 0, 0, 0, 0)
      else
        rows.push(
          a.force,
          a.power,
          b.institutions?.ai ?? 0,
          a.faculty * a.uptime,
          a.spent,
          a.education,
        )
    }
    const out = flush()
    k.capacity = out[7]
    k.support = out[8]
    k.rate = out[9]
    return {
      head: out[0],
      effective: out[1],
      education: out[5],
      potential: out[6],
    }
  }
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
  const tier = (f.project && nextNode(f, f.project)?.era) || 2
  const req = requirements(tier)
  const coverage = head
    ? Math.min(
        2,
        effective / (req.labs * head),
        faculty / (req.faculty * head),
        spent / (req.spending * head),
      )
    : 0
  // Large projects can run experiments in parallel, but only when all
  // three inputs exceed the staffing and funding targets. At most two
  // complete teams can share the work, with diminishing returns.
  const teams = Math.sqrt(Math.max(0, coverage))
  const parallel = 1 + Math.max(0, teams - 1) * Math.max(0, (tier - 3) / 2)
  const potential =
    (Math.log10(1 + effective) / 6) *
    (1 + 0.12 * (f.bonuses['発明家'] ?? 0)) *
    parallel
  k.capacity = (0.5 + education * 1.15) * parallel
  k.support = tier <= 2 ? 1 : Math.min(1, teams)
  k.rate = Math.min(k.capacity, potential) * k.support
  return { head, effective, education, potential }
}
export function research(w: World, f: Faction, homes: Base[]) {
  const { head, effective, education, potential } = researchCapacity(f, homes)
  const k = f.knowledge!
  maintain(w, f, head)
  k.aid = undefined
  if ((f.researchFreezeUntil ?? 0) > w.day) {
    k.rate = 0
  }
  for (const t of techs) {
    if (k.proof[t] !== undefined && k.rate > 0) {
      const proof = (k.proof[t] = k.proof[t]! + Math.min(1, k.rate * 2))
      if (proof >= 2 + eraOf(t, owned(k, t))) {
        f.tech[t] = owned(k, t)
        delete k.proof[t]
      }
    }
  }
  if (!f.project && techs.every((x) => k.count[x] === paths[x].length)) {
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
  if (!effective) return
  let carried: number | undefined
  const live = wasm?.world
  if (live) {
    const channels = [
      '',
      '宗属交流',
      '技術者移民',
      '共同研究協定',
      '共同防衛研究',
      '通商',
    ]
    const ids: string[] = []
    const rows = [
      education,
      potential,
      k.capacity,
      k.support ?? 1,
      f.research,
      k.rate,
      studyCost(k, n),
      0,
      -1,
      0,
    ]
    const flush = () => {
      const out = live.run(30, rows, 5)
      if (out[1] >= 0)
        k.aid = {
          node: n.id,
          source: ids[out[1]],
          channel: channels[out[2]],
          bonus: out[0],
        }
      ids.length = 0
      rows.length = 7
      rows.push(out[0], -1, out[2])
      return out
    }
    if (head && k.rate)
      for (const id in w.factions) {
        const other = w.factions[id]
        if (other === f || other.mergedInto) continue
        const known =
          other.knowledge?.count[n.field] ?? completed(other.tech[n.field])
        if (known <= k.count[n.field]) continue
        if (rows.length + 7 > 4096) flush()
        const key = relationKey(id, f.id)
        ids.push(id)
        rows.push(
          w.relations[key] ?? 0,
          +w.wars.some((x) => relationKey(x.attacker, x.defender) === key),
          +(f.overlordId === id || other.overlordId === f.id),
          +((k.immigrants?.[id] ?? 0) >= w.day),
          +(n.track === '軍事'),
          w.treaties?.[key]?.level ?? 0,
          f.bilateral?.[id] ?? 0,
        )
      }
    const out = flush()
    f.research = out[3]
    carried = out[4]
  } else {
    if (head && effective && k.rate)
      k.aid = findAid(
        w,
        f,
        n,
        Math.min(
          1,
          (0.1 + education * 0.7 + Math.max(0, potential - k.capacity) * 0.55) *
            (k.support ?? 1),
        ),
      )
    f.research += researchSpeed(k) / studyCost(k, n)
  }
  k.partial[n.id] = f.research
  if (f.research >= 1) {
    const extra = carried ?? (f.research - 1) * studyCost(k, n)
    complete(w, f, t)
    f.project = selectProject(w, f, homes)
    const next = f.project && nextNode(f, f.project)
    f.research = next
      ? (k.partial[next.id] ?? 0) + extra / studyCost(k, next)
      : 1
  }
}
