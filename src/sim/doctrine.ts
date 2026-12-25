import type { Axis } from '../data/values'
import { YEAR, record, roll } from './core'
import type { Faction, Values, World } from './types'

// What a government does with its treasury is a matter of what kind of nation
// it is. Character decides which programmes exist at all; among those it is a
// political choice, not a search for the best outcome. Nothing here compares
// expected results, and a poor choice stays in force until the term ends.
export type Programme = {
  // A nation must stand on this side of each line for the option to exist.
  above?: Partial<Values>
  below?: Partial<Values>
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
export type FiscalCourse = { name: Doctrine; since: number; until: number }

const names = Object.keys(programmes) as Doctrine[]

// Options open to a nation of this character, with their political support:
// the further its values lie beyond the line, on either side, the stronger.
export function openCourses(values: Values) {
  const open: { name: Doctrine; support: number }[] = []
  for (const name of names) {
    const { above, below }: Programme = programmes[name]
    let least = Infinity
    for (const k in above)
      least = Math.min(least, values[k as Axis] - above[k as Axis]!)
    for (const k in below)
      least = Math.min(least, below[k as Axis]! - values[k as Axis])
    if (least < 0) continue
    open.push({ name, support: 12 + (least === Infinity ? 0 : least) })
  }
  return open
}

// A term lasts three to five years. A revolution that leaves the course without
// support ends it early. So do creditors, who do not dictate the successor:
// they only rule out borrowing for the next term.
export function reviewCourse(w: World, f: Faction): Programme {
  const now = f.course,
    broke = !!f.budget?.stress
  const open = openCourses(f.values).filter(
    (x) => !broke || x.name !== '借入拡張',
  )
  if (now && w.day < now.until && open.some((x) => x.name === now.name))
    return programmes[now.name]
  let ticket = roll(w) * open.reduce((sum, x) => sum + x.support, 0)
  let name = open[0].name
  for (const x of open) {
    name = x.name
    if ((ticket -= x.support) < 0) break
  }
  const until = w.day + (3 + 2 * roll(w)) * YEAR
  f.course = { name, since: now?.name === name ? now.since : w.day, until }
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
