// node scripts/site-inputs.mjs saves/seed168-300.json.gz ムンバイ
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const w = JSON.parse(gunzipSync(readFileSync(process.argv[2]))).world
const b = Object.values(w.bases).find(
  (b) => b.name === process.argv[3] || b.id === process.argv[3],
)
if (!b?.plant || !b.accounts) throw Error('決算のある拠点名またはIDを指定')
const p = b.plant,
  a = b.accounts,
  scale = (w.usdPerCr * 365.2425) / 30
const items = []
let total = 0
for (const [i, units] of p.inputs.entries()) {
  if (!units) continue
  const lots = []
  for (let j = 0; j < p.inputLots?.length; j += 3)
    if (p.inputLots[j + 1] === i)
      lots.push({ output: p.inputLots[j], units: p.inputLots[j + 2] })
  const annualCr = units * p.price[i] * scale
  total += annualCr
  items.push({
    i,
    units,
    used: p.used[i],
    made: p.made[i],
    lots,
    unassigned: units - lots.reduce((n, l) => n + l.units, 0),
    priceCr: p.price[i] * w.usdPerCr,
    annualCr,
  })
}
const audit = w.factions[b.ownerId].accounts.audit
console.log(
  JSON.stringify(
    {
      day: w.accountsDay,
      id: b.id,
      items,
      goodsInputsCr: total,
      otherInputsCr: a.intermediate * w.usdPerCr - total,
      grossCr: a.gross * w.usdPerCr,
      gdpCr: a.gdp * w.usdPerCr,
      nationalExpenseGapCr: audit?.expenseGap * w.usdPerCr,
      nationalInventoryChangeCr: audit?.inventory * w.usdPerCr,
      damage: b.damage,
      works: b.works,
      maintenancePaid: b.maintenancePaid,
    },
    null,
    2,
  ),
)
