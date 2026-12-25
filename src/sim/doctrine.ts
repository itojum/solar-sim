import {
  collapseRisk,
  draw,
  openRegimes,
  regimes,
  support,
  type Conditions,
  type Regime,
  type RegimeName,
} from './government'
import { YEAR, record, roll } from './core'
import type { Base, Faction, Values, World } from './types'

// What a government does with its treasury is a matter of what kind of nation
// it is. Character decides which programmes exist at all; among those it is a
// political choice, not a search for the best outcome. Nothing here compares
// expected results, and a poor choice stays in force until the term ends.
// A nation must stand on the right side of each line for the option to exist.
export type Programme = Conditions & {
  // Months of spending kept in hand.
  months: number
  // Part of the remaining idle cash used each year.
  draw: number
  // Part of that cash returned as lower income tax. The rest is spent.
  cut: number
  // Deliberate borrowing, annual share of trend GDP.
  deficit: number
  // Weights on the regular spending programmes.
  defense: number
  research: number
  works: number
  social: number
}
const plain = {
  months: 4,
  draw: 0.1,
  cut: 0,
  deficit: 0,
  defense: 1,
  research: 1,
  works: 1,
  social: 1,
}
export const programmes = {
  // Every nation can simply spend what it earns and leave the balance alone.
  均衡財政: { ...plain, draw: 0 },
  小さな政府: {
    ...plain,
    below: { welfare: 50 },
    draw: 0.15,
    cut: 1,
    social: 0.75,
  },
  福祉国家: {
    ...plain,
    above: { welfare: 50 },
    draw: 0.15,
    defense: 0.8,
    social: 1.45,
  },
  軍備増強: {
    ...plain,
    above: { military: 50 },
    draw: 0.15,
    defense: 2,
    social: 0.8,
  },
  軍縮: {
    ...plain,
    below: { military: 40 },
    cut: 0.5,
    defense: 0.4,
    works: 1.2,
  },
  国土開発: {
    ...plain,
    above: { expansion: 50 },
    draw: 0.2,
    works: 2,
    social: 0.9,
  },
  技術立国: { ...plain, above: { science: 50 }, draw: 0.12, research: 1.6 },
  国家備蓄: { ...plain, above: { caution: 55 }, months: 24, draw: 0.05 },
  借入拡張: {
    ...plain,
    above: { expansion: 45 },
    below: { caution: 45 },
    draw: 0.25,
    deficit: 0.03,
    works: 1.5,
  },
} satisfies Record<string, Programme>
export type Doctrine = keyof typeof programmes
export type FiscalCourse = {
  name: Doctrine
  since: number
  until: number
  ruler?: string
}

const names = Object.keys(programmes) as Doctrine[]

// Options open to a nation of this character under this form of rule.
export function openCourses(values: Values, rule?: RegimeName) {
  const { always, never }: Partial<Regime> = rule ? regimes[rule] : {}
  const open: { name: Doctrine; support: number }[] = []
  for (const name of names) {
    if (name === never) continue
    const option: Programme = programmes[name]
    const s = support(values, option) ?? (name === always ? 12 : 0)
    if (s) open.push({ name, support: s })
  }
  return open
}

// Replace the form of rule with another the nation's character allows.
// Those now in power start with a course of their own.
export function overthrow(w: World, f: Faction) {
  const old = f.government!.name
  const open = openRegimes(f.values).filter((x) => x.name !== old)
  if (!open.length) return
  const name = draw(open, roll(w))
  f.government = { name, since: w.day }
  if (f.course) f.course.until = w.day
  record(
    w,
    'development',
    f.name + 'の政体が' + old + 'から' + name + 'に移行',
    [f.id],
    w.bases[f.capitalId]?.bodyId,
  )
}
export function reviewGovernment(w: World, f: Faction, homes: Base[]) {
  const risk = collapseRisk(f.government!, homes, w.day)
  if (risk && roll(w) < risk) overthrow(w, f)
}

const ruler = (w: World, f: Faction) =>
  w.activePeople.find(
    (id) => w.people[id].factionId === f.id && w.people[id].role === '指導者',
  )

// A course lasts for the term the form of rule sets, or for a reign. Losing
// its support in a revolution ends it early. So do creditors, who do not name
// the successor: they only rule out borrowing for the next term.
export function reviewCourse(w: World, f: Faction): Programme {
  const now = f.course,
    broke = !!f.budget?.stress
  const rule: Regime = regimes[f.government!.name]
  const open = openCourses(f.values, f.government!.name).filter(
    (x) => !broke || x.name !== '借入拡張',
  )
  const standing = open.find((x) => x.name === now?.name)
  const reigning = now?.ruler
    ? w.people[now.ruler]?.died === undefined && now.until > w.day
    : !!now && w.day < now.until
  if (now && standing && reigning) return programmes[now.name]
  if (standing) standing.support *= rule.continuity
  const name = draw(open, roll(w))
  const years = rule.term[0] + (rule.term[1] - rule.term[0]) * roll(w)
  const crown = rule.reign ? ruler(w, f) : undefined
  f.course = {
    name,
    since: now?.name === name ? now.since : w.day,
    until: w.day + (crown ? 100 : years) * YEAR,
  }
  if (crown) f.course.ruler = crown
  if (now && now.name !== name)
    record(
      w,
      'development',
      f.name + 'が財政路線を「' + now.name + '」から「' + name + '」へ転換',
      [f.id],
      w.bases[f.capitalId]?.bodyId,
    )
  return programmes[name]
}
