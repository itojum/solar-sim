// 企業の余剰現金と家計の予備資金不足を保存データから集計する。読み取りのみ。
// 使い方: node scripts/surplus-study.mjs saves/seed0-200.json.gz ...
// 金額は年率GDPの12分の1を100とする。単位の換算は不要。
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const sectors = new Set(['医療', '介護', '保育', '教育・職業訓練', '情報通信',
  '商業・生活支援', '旅客・観光', '金融・保険'])
const sector = (b, name) => sectors.has(name) ? 'サービス'
  : b.factories?.includes(name) || name === '造船所' ? '製造・採掘' : '基礎施設・その他'
const post = (row, values) => {
  for (const key in values) row[key] = (row[key] ?? 0) + values[key]
}

// 配当の下限（固定費36期分の65%）を超え、次の給与と預かり金を除いた額。
// 増設の取り置きは含むため、実際に還元できる額より多めになる。
function employer(x) {
  const payroll = x.payroll ?? 0
  const row = { 手元資金: x.reserves, 給与: payroll, 利益: x.profit, 未払い: x.arrears ?? 0 }
  if (x.arrears || x.wageClaim || x.subsidy || !(x.profit > 0) || !(x.earningsTrend > 0)) return row
  const spare = x.reserves - payroll - (x.customerFunds ?? 0) - (x.merchantDue ?? 0) -
    Math.max(x.advanced ?? 0, x.float ?? 0)
  const surplus = Math.max(0, spare - 0.65 * (x.capacity ?? 0))
  return { ...row, 余剰: surplus, 上限: Math.min(surplus, x.profit, x.earningsTrend) }
}

for (const file of process.argv.slice(2)) {
  const { world: w } = JSON.parse(gunzipSync(readFileSync(file)))
  const total = {}, industries = {}, classes = {}, nations = {}
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned' || b.unmanned) continue
    const country = (nations[w.factions[b.ownerId].name] ??= {})
    for (const [name, x] of Object.entries(b.businesses ?? {})) {
      if (x.state === '閉鎖') continue
      const lots = b.plots?.[name]?.lots.filter((l) => l.employer) ?? []
      for (const e of lots.length > 1 ? lots.map((l) => l.employer) : [x]) {
        const row = employer(e)
        for (const target of [total, country, (industries[sector(b, name)] ??= {})]) post(target, row)
      }
    }
    for (const [i, g] of (b.households?.groups ?? []).entries()) {
      const target = g.reserveTarget ?? 0, short = g.savings < target
      const row = {
        預貯金: g.savings, 予備目標: target, 不足額: short ? target - g.savings : 0,
        所得: g.wages + g.support + g.benefits + g.dividends, 配当: g.dividends, 支出: g.spent,
        人口: g.population, 不足人口: short ? g.population : 0,
      }
      for (const target of [total, country, (classes[['一般就業者', '高技能就業者', '失業者', '扶養・高齢'][i]] ??= {})])
        post(target, row)
    }
  }
  const month = Object.values(w.factions).reduce((n, f) =>
    n + (f.mergedInto ? 0 : f.accounts?.gdp ?? 0), 0) / 12
  const show = (row) => {
    const { 人口: people, 不足人口: short, ...values } = row
    const out = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, +(100 * v / month).toFixed(2)]))
    return people ? { ...out, '不足人口%': +(100 * short / people).toFixed(2) } : out
  }
  const table = (rows) => console.table(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, show(v)])))
  console.log(`\nseed ${w.seed} 西暦${Math.round(2000 + w.day / 365.2425)}年（月GDP=100）`)
  table({ 全体: total })
  table(industries)
  table(classes)
  table(Object.fromEntries(Object.entries(nations).sort((a, b) => b[1].所得 - a[1].所得).slice(0, 12)))
}
