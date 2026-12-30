import { engine as wasm } from '../wasm/engine'
import { layOutFaction } from './shapes'
import { regionOf } from '../data/regions'
import { efficiencyLabel, efficiencyNumeral } from '../data/efficiency'
import { draw, openRegimes } from './government'
import data from '../data/economy.json'
import names from '../data/civilizations.json'
import type {
  World,
  Goods,
  Faction,
  TechSource,
  Resource,
  Tech,
  EventKind,
  Values,
} from './types'

export const START_DAY = 9496.5
export const YEAR = 365.2425
export const bodies: Record<string, typeof data.bodies.earth> = data.bodies
export const resources = Object.keys(data.resources) as Resource[]
export const resourceNames = Object.fromEntries(
  resources.map((r) => [r, data.resources[r].name]),
) as Record<Resource, string>
export const bodyNames = Object.fromEntries(
  Object.entries(bodies).map(([id, b]) => [id, b.name]),
)
export const techNames = {
  propulsion: '推進',
  life: '生命維持',
  mining: '採掘',
  weapons: '兵器',
  terraform: '環境工学',
  energy: '発電・蓄電',
  automation: '効率レベル',
  medicine: '宇宙医学',
  shipbuilding: '造船',
  navigation: '航法',
}
export const techs = Object.keys(techNames) as Tech[]
// Efficiency is shown by its numeral alone, other fields as "推進 Lv.3".
export const levelMark = (t: Tech, level: number) =>
  t === 'automation' ? efficiencyNumeral(level) : 'Lv.' + level
export const levelName = (t: Tech, level: number) =>
  t === 'automation' ? efficiencyLabel(level) : techNames[t] + ' Lv.' + level
export const baseline = () =>
  Object.fromEntries(techs.map((t) => [t, 1])) as Record<Tech, number>
export const roles = ['指導者', '発明家', '提督', '独立運動家']
export function dvLimit(f: TechSource) {
  return data.engines[f.tech.propulsion - 1]
}
export function empty(): Goods {
  return { water: 0, metal: 0, energy: 0, food: 0, fuel: 0 }
}
export function clamp(n: number, hi = 100, lo = 0) {
  return n < lo ? lo : n > hi ? hi : n
}
// Mulberry32, with all generator state in the serialized world.
export function roll(w: Pick<World, 'rngState'>) {
  if (wasm?.world && 'day' in w) return wasm.world.roll(w)
  let t = (w.rngState = (w.rngState + 0x6d2b79f5) >>> 0)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export function pick<T>(w: World, a: T[]) {
  return a[Math.floor(roll(w) * a.length)]
}
export function traits(w: World): Values {
  const value = () => Math.round(15 + roll(w) * 80)
  return {
    expansion: value(),
    trade: value(),
    military: value(),
    autonomy: value(),
    ...outlook(w.rngState),
  }
}
// These four came after the first saves. They use a stream of their own,
// so the four older values and every later event keep their sequence.
function outlook(state: number) {
  const own = { rngState: (state ^ 0x5bd1e995) >>> 0 }
  const value = () => Math.round(15 + roll(own) * 80)
  return {
    welfare: value(),
    science: value(),
    caution: value(),
    control: value(),
  }
}
function firstRule(values: Values, state: number, since: number) {
  const name = draw(
    openRegimes(values),
    roll({ rngState: (state ^ 0x2545f491) >>> 0 }),
  )
  return { name, since }
}
// Give nations of an old save the missing part of their character. It follows
// from the seed and the nation alone, so every load gives the same answer.
export function completeValues(w: World) {
  for (const id in w.factions) {
    const f = w.factions[id]
    const state = (w.seed + 0x9e3779b9 * (Number(id.slice(1)) + 1)) >>> 0
    if (f.values.control === undefined)
      f.values = { ...f.values, ...outlook(state) }
    f.government ??= firstRule(f.values, state, f.founded)
  }
}
export function record(
  w: World,
  kind: EventKind,
  text: string,
  actors: string[] = [],
  bodyId?: string,
  byPlayer = false,
) {
  w.chronicle.push({ day: w.day, kind, text, actors, bodyId, byPlayer })
}
export function newFaction(
  w: World,
  name: string,
  capitalId: string,
  color: string,
  parent?: Faction,
) {
  const id = 'f' + Object.keys(w.factions).length
  const values = traits(w)
  if (parent)
    for (const k of Object.keys(values) as (keyof Values)[])
      values[k] = clamp(
        Math.round(
          parent.values[k] * 0.55 +
            values[k] * 0.45 +
            (k === 'autonomy' ? 20 : 0),
        ),
      )
  const f = layOutFaction({
    id,
    name,
    capitalId,
    color,
    founded: w.day,
    values,
    research: roll(w) * 0.3,
    tech: parent ? { ...parent.tech } : baseline(),
    truce: 0,
    bonuses: {},
    government: firstRule(values, w.rngState, w.day),
  })
  if (parent) {
    f.parentId = parent.id
    if (parent.priceTerms) f.priceTerms = { index: parent.priceTerms.index }
    if (parent.region) f.region = parent.region
  }
  for (const key in w.factions)
    w.relations[relationKey(id, key)] = Math.round(roll(w) * 90 - 35)
  w.factions[id] = f
  return f
}
// Diplomacy, relief and migration query the same pairs repeatedly.
// Keep only strings, never the mutable diplomatic state of a world.
const pairs = new Map<string, Map<string, string>>()
export function relationKey(a: string, b: string) {
  const first = a < b ? a : b
  const last = a < b ? b : a
  let partners = pairs.get(first)
  if (!partners) {
    if (pairs.size >= 128) pairs.clear()
    pairs.set(first, (partners = new Map()))
  }
  let key = partners.get(last)
  if (key === undefined) {
    if (partners.size >= 128) partners.clear()
    key = first + '|' + last
    partners.set(last, key)
  }
  return key
}
export function addPerson(w: World, f: Faction, role: string) {
  const id = 'p' + w.serial++
  const region = regionOf(f)
  const [given, family] = region
    ? pick(w, region.people)
    : [names.given, names.family]
  const first = pick(w, given),
    last = pick(w, family)
  const p = (w.people[id] = {
    id,
    name: region?.familyFirst ? last + first : first + '・' + last,
    role,
    factionId: f.id,
    born: w.day - Math.floor((28 + roll(w) * 30) * YEAR),
    lifespan: Math.floor((65 + roll(w) * 35) * YEAR),
  })
  w.activePeople.push(id)
  f.bonuses[role] = (f.bonuses[role] || 0) + 1
  return p
}
export function retire(w: World, id: string) {
  const p = w.people[id],
    f = w.factions[p.factionId]
  p.died = w.day
  w.activePeople.splice(w.activePeople.indexOf(id), 1)
  f.bonuses[p.role]--
}
