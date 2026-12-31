import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { clamp } from './core'
import type { Base, Faction } from './types'

// Who pays for a berth to another world. The shares always add up to one. A
// party that cannot afford its share makes the voyage smaller. The rest is
// never passed on to the others.
export type Shares = {
  // Government of the port of departure
  state: number
  // Government of the destination
  host: number
  // Profitable firms at the destination
  firms: number
  // The migrants, out of their savings
  self: number
}

const above = (n: number) => clamp((n - 50) / 50, 1)
// Character sets how strong each leaning is. A fiscal course that pursues the
// same aim only raises it to this level, so one trait never counts twice.
const committed = 0.8
type Leanings = Record<
  'welfare' | 'thrift' | 'expansion' | 'trade' | 'caution',
  number
>
function leanings(f: Faction): Leanings {
  const v = f.values,
    course = f.course?.name
  const lean = (value: number, ...names: string[]) =>
    Math.max(above(value), course && names.includes(course) ? committed : 0)
  return {
    welfare: lean(v.welfare, '福祉国家'),
    thrift: lean(100 - v.welfare, '小さな政府'),
    expansion: lean(v.expansion, '国土開発', '借入拡張'),
    trade: lean(v.trade),
    caution: lean(v.caution, '国家備蓄'),
  }
}
// The weights are game assumptions. A nation without any leaning pays as
// much as the migrants and the receiving side each do.
function weights(f: Faction) {
  const l = leanings(f)
  return {
    state: Math.max(0.3, 1 + l.welfare + l.expansion - 0.6 * l.caution),
    receiver: 1 + 1.5 * l.trade,
    self: 1 + 1.2 * l.thrift,
    // Trading nations leave recruitment to the firms.
    firms: 0.5 + 0.5 * l.trade,
  }
}

// The receiving nation settles its side first. The sending nation divides
// what is left between itself and the migrants.
export function fareShares(sender: Faction, receiver: Faction): Shares {
  const from = weights(sender),
    to = weights(receiver)
  const received = to.receiver / (to.state + to.receiver + to.self)
  const rest = 1 - received
  const state = (rest * from.state) / (from.state + from.self)
  return {
    state,
    host: received * (1 - to.firms),
    firms: received * to.firms,
    self: rest - state,
  }
}

const reasons: Record<keyof Leanings, string> = {
  welfare: '福祉を重んじ、国の負担を増やす',
  thrift: '公費を抑え、本人の負担を増やす',
  expansion: '開拓を国の事業とみなし、国の負担を増やす',
  trade: '交易を重んじ、受け入れ先の企業の負担を増やす',
  caution: '手元の現金を守り、国の支出を抑える',
}
export function fareReasons(f: Faction) {
  const l = leanings(f)
  return (Object.keys(reasons) as (keyof Leanings)[])
    .filter((k) => l[k] >= 0.15)
    .sort((a, b) => l[b] - l[a])
    .map((k) => reasons[k])
}

// Most a treasury puts into one voyage. A cautious one keeps its cash.
const ceiling = (f: Faction) =>
  0.01 * (1 - 0.75 * leanings(f).caution) * Math.max(0, f.budget?.reserves ?? 0)
// A quote can be resized before payment. No cash moves until it is
// accepted, so use the same employers and balance throughout that quote.
export function recruiters(b: Base) {
  const shops = []
  let cash = 0
  for (const name in b.businesses) {
    const x = b.businesses[name]
    if (
      branchFacts.profit(x) > 0 &&
      x.reserves > 0 &&
      !x.arrears &&
      jobFields.state(x) !== '閉鎖'
    ) {
      shops.push(x)
      cash += x.reserves
    }
  }
  return { shops, cash }
}

// Part of the planned bill the states and firms can cover, from 0 to 1.
export function sponsorable(
  sender: Faction,
  target: Base,
  receiver: Faction,
  bill: number,
  s: Shares,
  firms = recruiters(target),
) {
  const part = (limit: number, due: number) => (due > 0 ? limit / due : 1)
  const states =
    sender === receiver
      ? part(ceiling(sender), bill * (s.state + s.host))
      : Math.min(
          part(ceiling(sender), bill * s.state),
          part(ceiling(receiver), bill * s.host),
        )
  return clamp(Math.min(states, part(0.1 * firms.cash, bill * s.firms)), 1)
}

// Collect the shares of the states and firms. Call only after sponsorable
// has returned 1.
export function collectSponsors(
  sender: Faction,
  target: Base,
  receiver: Faction,
  bill: number,
  s: Shares,
  firms = recruiters(target),
) {
  for (const [f, sum] of [
    [sender, bill * s.state],
    [receiver, bill * s.host],
  ] as const) {
    if (!(sum > 0)) continue
    f.budget!.reserves -= sum
    f.settlementBill = (f.settlementBill ?? 0) + sum
  }
  const { shops, cash } = firms
  if (cash > 0) for (const x of shops) x.reserves *= 1 - (bill * s.firms) / cash
}

// Income groups whose average savings cover the migrant's part of the fare
// with a quarter to spare. The others stay behind.
export function payingGroups(b: Base, fare: number) {
  const groups = b.households?.groups ?? []
  const able = groups.map(
    (g) => g.population > 0 && (0.75 * g.savings) / g.population >= fare,
  )
  let people = 0,
    all = 0
  groups.forEach((g, i) => {
    all += g.population
    if (able[i]) people += g.population
  })
  return { able, share: all > 0 ? people / all : 0 }
}
