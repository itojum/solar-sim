import type { liveWorld } from '../wasm/live'
import { START_DAY, record, relationKey } from './core'
import { products } from './products'
import { tradeProfiles } from './tradeProfile'
import { negotiateLedger } from './treaties'
import type { Policy } from './tariff'
import type { Faction, World } from './types'

type Live = ReturnType<typeof liveWorld>
type Basket = Record<number, number>
const serial = (f: Faction) => Number(f.id.slice(1)) || 0

// The output slots are indexed by (buyer, seller, product). Keep original
// key and observation order for union ties and floating-point sums.
export function quarter(
  live: Live,
  w: World,
  members: Faction[],
  policies: readonly Policy[],
  rates: Record<Policy, number>,
  ceiling: number,
) {
  const countries = new Map(members.map((f, i) => [f.id, i]))
  const capacity = new Map<string, ArrayLike<number>[]>()
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned' || b.blockade || !b.plant) continue
    let sites = capacity.get(b.ownerId)
    if (!sites) capacity.set(b.ownerId, (sites = []))
    sites.push(b.plant.available ?? b.plant.made)
  }
  const flows: Record<string, Record<string, Basket>> = {}
  const keys = new Set(Object.keys(w.treaties ?? {}))
  const observations: number[] = []
  let slots = 0
  const duties = members.map((f, i) => {
    const buyers: Record<string, Basket> = (flows[f.id] = {})
    const rows = f.tradeWindow ?? []
    for (const row of rows) {
      if (!row.suppliers) continue
      observations.push(i, -1, -1, 0)
      for (const [seller, goods] of Object.entries(row.suppliers)) {
        const basket = (buyers[seller] ??= {})
        keys.add(relationKey(seller, f.id))
        for (const key in goods) {
          const item = Number(key)
          observations.push(
            i,
            countries.get(seller) ?? -1,
            (basket[item] ??= slots++),
            goods[item],
          )
        }
      }
    }
    const sites = capacity.get(f.id) ?? []
    const n = rows[0]?.made.length ?? 0
    const words =
      n && f.duties?.day !== w.day
        ? 6 + 9 * n + rows.length * (2 + 3 * n) + sites.length * n
        : 0
    return { f, sites, n, rows, words, start: 0 }
  })
  const totalsStart = 12 + 13 * members.length
  let length = totalsStart + slots
  for (const d of duties) {
    d.start = length
    length += d.words
  }
  const data = live.ledger(235, length + observations.length, (out) => {
    out.set([
      w.day,
      START_DAY,
      w.treatyDay ?? -1,
      members.length,
      slots,
      0,
      ...policies.map((p) => rates[p]),
    ])
    for (const [i, { f, sites, n, rows, start, words }] of duties.entries()) {
      const v = f.values,
        c = f.tradeCabinet
      out.set(
        [
          v.trade,
          v.military,
          v.autonomy,
          v.expansion,
          f.policy ? policies.indexOf(f.policy) : -1,
          w.bases[f.capitalId]?.welfare ?? 1,
          +!c,
          c?.since ?? 0,
          c?.pressure ?? 0,
          c?.reviews ?? 0,
          0,
          0,
          words,
        ],
        12 + i * 13,
      )
      if (!words) continue
      out.set([n, rows.length, sites.length, 0, 0, ceiling], start)
      let k = start + 6
      const unmet = w.regionalPolicy?.byOwner[f.id]?.shortage
      for (let j = 0; j < n; j++, k += 9) {
        out[k + 1] = unmet?.[j] ?? 0
        out[k + 2] = f.duties?.adjustment[j] ?? 0
      }
      for (const row of rows) {
        out[k++] = row.balance
        out[k++] = row.gdp
        for (const vals of [row.incoming, row.made, row.used]) {
          out.set(vals, k)
          k += n
        }
      }
      for (const vals of sites) {
        out.set(vals, k)
        k += n
      }
    }
    out.set(observations, length)
  })
  const totals: Record<string, number> = {},
    coverage: Record<string, number> = {}
  for (const [i, { f, n, rows, start, words }] of duties.entries()) {
    const at = 12 + i * 13
    f.policy = policies[data[at + 4]]
    f.tradeCabinet ??= {
      since: data[at + 7],
      reviews: data[at + 9],
      pressure: data[at + 8],
    }
    totals[f.id] = data[at + 10]
    coverage[f.id] = data[at + 11]
    if (!words) continue
    const column = (offset: number) =>
      Array.from({ length: n }, (_, j) => data[start + 6 + 9 * j + offset])
    f.duties = {
      day: w.day,
      periods: rows.length,
      balance: data[start + 3],
      gdp: data[start + 4],
      dependency: column(7),
      capacity: column(3),
      demand: column(6),
      adjustment: column(8),
    }
  }
  if (!data[5]) return
  for (const f of members) {
    f.customsPartner = undefined
    for (const basket of Object.values(flows[f.id]))
      for (const item in basket) basket[item] = data[totalsStart + basket[item]]
  }
  w.treatyDay = w.day
  negotiateLedger(live, w, tradeProfiles(w), keys, flows, totals, coverage)
}

// The hearing calendar depends on persistent IDs and the world seed only.
// New countries are scheduled in a batch. Neither saving nor loading copies
// views of the scratch ledger, and an idle day needs no Wasm call.
const calendars = new WeakMap<
  World,
  { seed: number; delays: Map<string, number> }
>()
function schedule(live: Live, w: World) {
  let calendar = calendars.get(w)
  if (!calendar || calendar.seed !== w.seed) {
    calendar = { seed: w.seed, delays: new Map() }
    calendars.set(w, calendar)
  }
  const { delays } = calendar
  const added: Faction[] = []
  for (const id in w.factions) if (!delays.has(id)) added.push(w.factions[id])
  if (added.length) {
    const data = live.ledger(236, 1 + added.length, (out) => {
      out[0] = w.seed >>> 0
      for (const [i, f] of added.entries()) out[1 + i] = serial(f)
    })
    for (const [i, f] of added.entries()) delays.set(f.id, data[1 + i])
  }
  return delays
}

export function hearings(live: Live, w: World, policies: readonly Policy[]) {
  const elapsed = (w.day - START_DAY) % 90
  const delays = elapsed >= 1 && elapsed <= 29 ? schedule(live, w) : undefined
  const events: {
    f: Faction
    hearing: boolean
    items: number[]
    n: number
    start: number
  }[] = []
  let size = 1
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    const hearing = delays?.get(f.id) === elapsed
    if (!hearing) {
      if (!f.safeguards) continue
      let due = false
      for (const key in f.safeguards) {
        const s = f.safeguards[key]
        if (w.day >= (s.expired ? s.reapplyAfter : s.until)) {
          due = true
          break
        }
      }
      if (!due) continue
    }
    const items = Object.keys(f.safeguards ?? {}).map(Number)
    const n =
      hearing && f.duties && f.tradeWindow?.length === 12 ? products.length : 0
    events.push({ f, hearing, items, n, start: size })
    size += 19 + 5 * items.length + (n ? 12 + 48 * n : 0)
  }
  if (!events.length) return
  const data = live.ledger(237, size, (out) => {
    out[0] = w.day
    for (const { f, hearing, items, n, start } of events) {
      const b = w.bases[f.capitalId],
        c = f.tradeCabinet,
        v = f.values
      const war = w.wars.some((r) => r.attacker === f.id || r.defender === f.id)
      out.set(
        [
          serial(f),
          +hearing,
          +war,
          v.trade,
          v.military,
          v.autonomy,
          v.expansion,
          f.policy ? policies.indexOf(f.policy) : -1,
          b?.welfare ?? 1,
          c?.since ?? w.day,
          c?.candidate ? policies.indexOf(c.candidate) : -1,
          c?.reviews ?? 0,
          c?.pressure ?? b?.welfare ?? 1,
          +!!b,
          items.length,
          n,
          f.duties?.day ?? -1,
        ],
        start,
      )
      let k = start + 19
      for (const item of items) {
        const m = f.safeguards![item]
        out.set([m.until, m.reapplyAfter, +!!m.expired], k)
        k += 5
      }
      if (!n) continue
      for (const row of f.tradeWindow!) out[k++] = row.day
      for (let i = 0; i < n; i++) {
        out[k] = f.duties!.capacity[i]
        out[k + 1] = f.duties!.demand[i]
        out[k + 2] = items.indexOf(i)
        k += 12
        for (const row of f.tradeWindow!) {
          out[k++] = row.incoming[i]
          out[k++] = row.made[i]
          out[k++] = row.used[i]
        }
      }
    }
  })
  for (const { f, hearing, items, n, start } of events) {
    const body = w.bases[f.capitalId]?.bodyId
    const announce = (text: string) =>
      record(w, 'diplomacy', f.name + text, [f.id], body)
    let k = start + 19
    for (const item of items) {
      if (data[k + 3]) {
        f.safeguards![item].expired = true
        announce('で' + products[item].name + 'の緊急関税が期間満了')
      }
      if (data[k + 4]) delete f.safeguards![item]
      k += 5
    }
    if (!hearing) continue
    k += 12
    for (let i = 0; i < n; i++, k += 48) {
      if (!data[k + 3]) continue
      ;(f.safeguards ??= {})[i] = {
        rate: data[k + 3],
        started: w.day,
        until: data[k + 4],
        reapplyAfter: data[k + 5],
        baseline: data[k + 6],
        recent: data[k + 7],
        outputBefore: data[k + 8],
        outputNow: data[k + 9],
      }
      announce(
        'が' +
          products[i].name +
          'の輸入急増と国内減産を受け、緊急関税を発動（' +
          data[k + 10] +
          '日間、＋' +
          data[k + 11] +
          'ポイント）',
      )
    }
    const c = (f.tradeCabinet ??= {
      since: data[start + 9],
      reviews: data[start + 11],
      pressure: data[start + 12],
    })
    c.since = data[start + 9]
    c.reviews = data[start + 11]
    c.pressure = data[start + 12]
    c.candidate = data[start + 18] ? undefined : policies[data[start + 10]]
    if (data[start + 7] >= 0) f.policy = policies[data[start + 7]]
    if (data[start + 17]) announce('が通商方針を「' + f.policy + '」に変更')
  }
}
