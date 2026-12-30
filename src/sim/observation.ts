import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import { impediment, reviewsRequired, supportMonths } from './independence'
import { record } from './core'
import type { TradePeriod } from './dutyPolicy'
import type { World, Faction, Base } from './types'

export const influence: Record<string, string> = {
  指導者: '各拠点の不満の目標値を4点下げ、出生率の補正に1.2%を加算',
  発明家: '国の研究速度の倍率に0.12を加算',
  提督: '国の軍事力の倍率に0.16を加算',
  独立運動家:
    '不満の目標値を7点上げ、独自性が育つ拠点で年あたり約0.6点の上昇を追加',
}
export function movement(w: World, b: Base, f: Faction) {
  const reason = impediment(w, b, f)
  if (reason === '対象外') return
  if (reason === '首都') return ['首都', '首都は独立判定の対象外です。']
  if (reason === '退避・封鎖・侵攻の終了')
    return ['判定保留', reason + 'まで独立判定を保留します。']
  if (!reason) {
    const months = supportMonths(w, b)
    return [
      months === reviewsRequired - 1 ? '独立目前' : '独立要求',
      `独立条件を連続${months}期満たしています。${reviewsRequired}期連続で独立します。`,
    ]
  }
  if (b.identity >= 60 && b.unrest >= 48)
    return ['自治交渉の機運', '独立には' + reason + 'が必要です。']
  if (b.identity >= 45 && b.unrest >= 35)
    return [
      '独立運動の兆し',
      '独自性60以上かつ不満48以上で自治要求が強まります。',
    ]
  if (b.unrest >= 35)
    return [
      '不満の蓄積',
      '不満が35以上のまま独自性が45に達すると独立運動の兆しが現れます。',
    ]
  return ['平穏', '不満が35に達すると自治への動きに注意が必要です。']
}
export function traceMovement(w: World, b: Base, f: Faction) {
  const stage = movement(w, b, f)?.[0]
  if (b.movementStage === stage) return
  const prev = b.movementStage
  b.movementStage = stage
  if (!stage || (!stage.startsWith('自治') && !stage.startsWith('独立運動')))
    return
  if (
    prev?.startsWith('自治') ||
    (stage.startsWith('独立運動') &&
      w.day - (b.lastMovement ?? -Infinity) < 360)
  )
    return
  b.lastMovement = w.day
  record(
    w,
    'development',
    b.name +
      'で' +
      stage +
      '。不満' +
      Math.floor(b.unrest) +
      '・独自性' +
      Math.floor(b.identity) +
      '。' +
      (b.blockade
        ? '封鎖が不満を押し上げている。'
        : b.shortages > 15
          ? '供給不足が続いている。'
          : '自治への関心が高まっている。'),
    [f.id, b.id],
    b.bodyId,
  )
}

type Entry = { key: string; title: string; detail: string; score: number }
type Period = { real: number; cpi: number; debt: number; service: number }
export type Monitor = {
  day: number
  rows: Period[]
  issues: Entry[]
  notified: Record<string, number>
}
const pct = (v: number) => (100 * v).toFixed(1) + '%'
const avg = (a: Period[], k: keyof Period) =>
  a.reduce((s, r) => s + r[k], 0) / a.length
// Closed supplier baskets are immutable. The next 11 observations reuse
// the per-supplier sums, still adding periods and suppliers in ledger order.
// A repeated closing or a reload creates new baskets.
type Suppliers = NonNullable<TradePeriod['suppliers']>
type Purchase = { id: string; value: number }
const purchases = new WeakMap<Suppliers, Purchase[]>()
function supplierTotals(suppliers: Suppliers) {
  const known = purchases.get(suppliers)
  if (known) return known
  const sums: Purchase[] = []
  for (const id in suppliers) {
    let value = 0
    const goods = suppliers[id]
    for (const item in goods) value += goods[item]
    sums.push({ id, value })
  }
  purchases.set(suppliers, sums)
  return sums
}

function tradeIssue(red: number, ratio: number, score: number): Entry {
  return {
    key: 'trade',
    title: '貿易赤字が継続',
    detail:
      '12期中' +
      red +
      '期が赤字。純輸入はGDPの' +
      pct(ratio) +
      '。輸入価格が上がると家計や工場の負担が増します。',
    score,
  }
}
function supplierIssue(ratio: number, partner: string, score: number): Entry {
  return {
    key: 'supplier',
    title: '輸入先が集中',
    detail:
      '直近12期の輸入額の' +
      pct(ratio) +
      'が' +
      partner +
      'から。協定離脱や封鎖で調達が滞るおそれがあります。',
    score,
  }
}
function debtIssue(
  months: number,
  debt: number,
  service: number,
  score: number,
): Entry {
  return {
    key: 'debt',
    title: '債務負担が重い',
    detail:
      '直近' +
      months +
      '期平均で債務はGDPの' +
      pct(debt) +
      '、利払いは歳出の' +
      pct(service) +
      '。借換金利が上がると公共投資の余力が減ります。',
    score,
  }
}
function growthIssue(growth: number, score: number): Entry {
  return {
    key: 'growth',
    title: '実質GDPが縮小',
    detail:
      '直近12期平均が前の12期比で' +
      pct(growth) +
      '。物価の影響を除いても付加価値が減り、税収や雇用が弱まるおそれがあります。',
    score,
  }
}
function pricesIssue(change: number, score: number): Entry {
  return {
    key: 'prices',
    title: '消費者物価の下落が継続',
    detail:
      '直近12期の平均CPIは前の12期比で' +
      pct(change) +
      '。販売価格が下がると固定費や債務の負担が重くなります。',
    score,
  }
}

function publish(
  w: World,
  f: Faction,
  m: Monitor,
  issues: Entry[],
  alert?: Entry,
) {
  if (alert && m.rows.length >= 12) {
    record(
      w,
      'crisis',
      f.name + 'で経済警戒。' + alert.title + '。' + alert.detail,
      [f.id],
      w.bases[f.capitalId]?.bodyId,
    )
    m.notified[alert.key] = w.day
  }
  m.issues = issues
}

const keys = ['trade', 'supplier', 'debt', 'growth', 'prices']
function observeBatch(w: World, live: ReturnType<typeof liveWorld>) {
  const input: number[] = []
  const fresh: { basket: Suppliers; rows: Purchase[]; offsets: number[] }[] = []
  const pending: { f: Faction; m: Monitor; i: number; names: string[] }[] = []
  for (const f of Object.values(w.factions)) {
    const a = f.accounts,
      b = f.budget
    if (f.mergedInto || !a || !b || f.monitor?.day === w.day) continue
    const m: Monitor = f.monitor ?? {
      day: w.day,
      rows: [],
      issues: [],
      notified: {},
    }
    const i = input.length
    const history = m.rows.slice(-23)
    const trade = f.tradeWindow?.length === 12 ? f.tradeWindow : []
    input.push(
      a.real,
      a.cpi ?? 0,
      a.gdp,
      b.debt,
      b.spending,
      b.interest,
      history.length,
      trade.length,
      0,
    )
    for (const key of keys)
      input.push(m.issues.find((x) => x.key === key)?.score ?? 0)
    for (const key of keys) input.push(w.day - (m.notified[key] ?? -Infinity))
    input.push(0, 0)
    for (const p of history) input.push(p.real, p.cpi, p.debt, p.service)
    const suppliers = new Map<string, number>()
    const baskets = trade.map(({ suppliers: basket }) => {
      const known = basket && purchases.get(basket)
      const rows =
        known ?? Object.keys(basket ?? {}).map((id) => ({ id, value: 0 }))
      for (const { id } of rows)
        if (!suppliers.has(id)) suppliers.set(id, suppliers.size)
      const offsets: number[] = []
      if (basket && !known) fresh.push({ basket, rows, offsets })
      return { rows, offsets, known }
    })
    input[i + 8] = suppliers.size
    for (let j = 0; j < suppliers.size; j++) input.push(0)
    for (let j = 0; j < trade.length; j++) {
      const { rows, offsets, known } = baskets[j]
      const period = trade[j]
      input.push(period.balance, period.gdp, rows.length)
      for (const { id, value } of rows) {
        const index = suppliers.get(id)!
        if (known) input.push(index, value)
        else {
          // Negative index marks a new basket. Zig writes the sum back
          // over its count, ready to reuse for the next eleven closings.
          const goods = period.suppliers![id]
          offsets.push(input.length + 1)
          input.push(-1 - index, 0)
          const start = input.length
          for (const item in goods) input.push(goods[item])
          input[start - 1] = input.length - start
        }
      }
    }
    pending.push({ f, m, i, names: [...suppliers.keys()] })
  }
  if (!pending.length) return
  const data = live.ledger(96, input.length, (d) => d.set(input))
  for (const { basket, rows, offsets } of fresh) {
    for (let j = 0; j < rows.length; j++) rows[j].value = data[offsets[j]]
    purchases.set(basket, rows)
  }
  for (const { f, m, i, names } of pending) {
    f.monitor = m
    m.day = w.day
    m.rows.push({
      real: f.accounts!.real,
      cpi: f.accounts!.cpi ?? 0,
      debt: data[i],
      service: data[i + 1],
    })
    if (m.rows.length > 24) m.rows.shift()
    const issues: Entry[] = []
    let alert: Entry | undefined
    for (let j = 0; j < 5; j++) {
      const key = data[i + 15 + j],
        score = data[i + 10 + key]
      if (!(score > 0)) break
      let issue: Entry
      switch (key) {
        case 0:
          issue = tradeIssue(data[i + 2], data[i + 3], score)
          break
        case 1:
          issue = supplierIssue(
            data[i + 4],
            w.factions[names[data[i + 5]]]?.name ?? '単一国',
            score,
          )
          break
        case 2:
          issue = debtIssue(
            Math.min(12, m.rows.length),
            data[i + 6],
            data[i + 7],
            score,
          )
          break
        case 3:
          issue = growthIssue(data[i + 8], score)
          break
        case 4:
          issue = pricesIssue(data[i + 9], score)
          break

        default:
          throw Error('経済警戒の項目が不正です')
      }
      issues.push(issue)
      if (key === data[i + 20]) alert = issue
    }
    publish(w, f, m, issues, alert)
  }
}

// Only closing data is used. No changes to trade, RNG or the fiscal rules.
export function observeEconomy(w: World) {
  if (engine?.world) return observeBatch(w, engine.world)
  for (const f of Object.values(w.factions)) {
    const a = f.accounts,
      b = f.budget
    if (f.mergedInto || !a || !b || f.monitor?.day === w.day) continue
    const m: Monitor = f.monitor ?? {
      day: w.day,
      rows: [],
      issues: [],
      notified: {},
    }
    f.monitor = m
    m.day = w.day
    const rows = m.rows
    rows.push({
      real: a.real,
      cpi: a.cpi ?? 0,
      debt: a.gdp > 0 ? b.debt / a.gdp : 0,
      service: b.spending > 0 ? b.interest / b.spending : 0,
    })
    if (rows.length > 24) rows.shift()
    const issues: Entry[] = []
    const trade = f.tradeWindow ?? []
    if (trade.length === 12) {
      let out = 0,
        gdp = 0,
        amount = 0,
        top = 0,
        partner = '',
        red = 0
      const totals: Record<string, number> = {}
      for (const r of trade) {
        out -= r.balance
        gdp += r.gdp
        if (r.balance < 0) red++
        if (!r.suppliers) continue
        for (const { id, value } of supplierTotals(r.suppliers)) {
          totals[id] = (totals[id] ?? 0) + value
          amount += value
          if (totals[id] > top) {
            top = totals[id]
            partner = id
          }
        }
      }
      if (gdp > 0 && red >= 9 && out / gdp > 0.03)
        issues.push(tradeIssue(red, out / gdp, out / gdp / 0.05))
      if (amount > 0 && top / amount >= 0.7)
        issues.push(
          supplierIssue(
            top / amount,
            w.factions[partner]?.name ?? '単一国',
            (top / amount) * 1.4,
          ),
        )
    }
    const recent = rows.slice(-12)
    if (recent.length >= 6) {
      const debt = avg(recent, 'debt'),
        service = avg(recent, 'service')
      if ((debt >= 1 && service >= 0.15) || service >= 0.25 || debt >= 1.5)
        issues.push(
          debtIssue(recent.length, debt, service, Math.max(debt, service * 6)),
        )
    }
    if (rows.length === 24) {
      const prior = rows.slice(0, 12),
        real = avg(prior, 'real')
      if (real > 0) {
        const growth = avg(recent, 'real') / real - 1
        if (growth < -0.05) issues.push(growthIssue(growth, -growth * 15))
      }
      if (rows.every((r) => r.cpi > 0)) {
        const change = avg(recent, 'cpi') / avg(prior, 'cpi') - 1
        if (
          change < -0.01 &&
          recent.filter((r, i) => r.cpi < prior[i].cpi).length >= 9
        )
          issues.push(pricesIssue(change, -change * 35))
      }
    }
    issues.sort((x, y) => y.score - x.score)
    const alert = issues.find(
      (x) =>
        x.score >= 1.3 &&
        !m.issues.some(
          (old) => old.key === x.key && old.score >= 1.3 && rows.length > 12,
        ) &&
        w.day - (m.notified[x.key] ?? -Infinity) >= 1080,
    )
    publish(w, f, m, issues, alert)
  }
}
