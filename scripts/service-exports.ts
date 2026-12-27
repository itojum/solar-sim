// First twelve closings, annualised in billions of display Cr.
// Run on the parent with the same file to compare definitions and seeds.
import { createWorld, step } from '../src/sim'
import { YEAR } from '../src/sim/core'

const seed = Number(process.argv[2] ?? 2026)
const region = process.argv[3] ?? '北アメリカ'
const w = createWorld(seed)
const owner = Object.values(w.factions).find((f) => f.region === region)
if (!owner) throw Error(region)
const result: Record<string, number> = {}
const add = (key: string, amount: number) => {
  result[key] = (result[key] ?? 0) + (amount * (w.usdPerCr ?? 1)) / 12e9
}
const names = ['情報通信', '金融・保険', '教育・職業訓練'] as const
for (let month = 1; month <= 12; month++) {
  for (let day = 0; day < 30; day++) step(w)
  const a = owner.accounts!
  const goods = a.outgoing.reduce((sum, value) => sum + value, 0)
  add('GDP', a.gdp)
  add('財輸出', goods)
  add('サービス輸出', a.exports - goods)
  add('輸入', a.imports)
  add(
    '建材・加工食品・衣料・家庭用品・食料輸出',
    [33, 31, 30, 32, 3].reduce((v, i) => v + a.outgoing[i], 0),
  )
  add('電子部品輸出', a.outgoing[24])
  for (const name of names) {
    let sold = 0,
      bought = 0,
      output = 0,
      inputs = 0
    for (const b of Object.values(w.bases)) {
      const m = b.serviceMarket?.[name]
      if (!m) continue
      const c = m.clients
      if (c) {
        sold += c.sales
        bought += c.bought
        output += c.supplied
        inputs += c.received
      }
      if (b.ownerId !== owner.id || b.kind !== 'city') continue
      add(name + '企業向け売上', ((c?.sales ?? 0) * YEAR) / 30)
      add(name + '輸出', ((m.exports ?? 0) * YEAR) / 30)
      add(name + '損益', ((b.businesses?.[name]?.profit ?? 0) * YEAR) / 30)
    }
    for (const [left, right] of [
      [sold, bought],
      [output, inputs],
    ])
      if (!(Math.abs(left - right) <= 1e-8 * Math.max(1, left)))
        throw Error(name + ' 決算不一致 ' + month)
  }
}
console.log(seed, region, JSON.stringify(result))
