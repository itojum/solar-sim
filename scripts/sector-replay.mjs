// Run only against a trusted checkout. No simulation file on disk is modified.
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { resolve } from 'node:path'

const [path, root = '.', end = '2191', defer = '0'] = process.argv.slice(2)
const start = '    const step = Math.min(workRate(b), r.duration - r.done)'
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'adoption',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/sim/index.ts'))
          return (
            code.replace(
              '    closeAccounts(w)',
              '    closeAccounts(w);globalThis.transferBalance(w)',
            ) +
            "\nexport {layOutWorld} from './shapes'\nexport {upgradeResearchSave} from './researchSave'"
          )
        if (id.endsWith('/sim/sales.ts'))
          return code
            .replace(
              'revenue += sold * price',
              'revenue += sold * price; if(i===1)globalThis.metalSales(b.id,sold)',
            )
            .replace(
              'revenue += cargo.sold * price',
              'revenue += cargo.sold * price; if(i===1)globalThis.metalSales(b.id,cargo.sold)',
            )
            .replace(
              'revenue += o.revenue',
              'revenue += o.revenue; if(i===1)globalThis.metalSales(b.id,o.sold)',
            )
        if (!id.endsWith('/sim/methods.ts')) return
        if (!code.includes(start)) throw Error('改修判定の位置を確認')
        return code.replace(
          start,
          `if (b.ownerId==='f5' && r.branch==='automation' && r.level===6 && globalThis.shouldDefer(w.day,b.name,name))continue
${start}`,
        )
      },
    },
  ],
  build: {
    ssr: resolve(root, 'src/sim/index.ts'),
    write: false,
    rollupOptions: { input: resolve(root, 'src/sim/index.ts') },
  },
})
if (output.length !== 1) throw Error('unexpected chunks')
const { step, layOutWorld, upgradeResearchSave } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(output[0].code).toString('base64')
)
const { world: w, version } = JSON.parse(gunzipSync(readFileSync(path)))
layOutWorld(w)
upgradeResearchSave(w, version)
let closing
globalThis.transferBalance = (world) => {
  closing = {}
  for (const b of Object.values(world.bases)) {
    let net = 0
    for (const m of Object.values(b.serviceMarket ?? {}))
      net += m.remoteIncome - (m.remoteExpense ?? 0)
    if (net) closing[b.id] = net
  }
}
const sold = new Map()
globalThis.metalSales = (id, n) => sold.set(id, (sold.get(id) ?? 0) + n)
const year = (d) => new Date(946728000000 + d * 86400000).getUTCFullYear()
const attempts = {}
globalThis.shouldDefer = (day, site, name) => {
  attempts[site + '/' + name] ??= day
  return year(day) < Number(defer)
}
const prior = {}
while (year(w.day + 1) <= +end) {
  const close = (w.day + 1 - 9496.5) % 30 === 0
  const price = close ? w.chain.price[85] * w.chain.factor : 0
  if (close) sold.clear()
  step(w)
  if (!close) continue
  const row = {
    day: w.day,
    year: year(w.day),
    rate: w.usdPerCr,
    price,
    tech: w.factions.f5.tech.automation,
    metal: 0,
    india: w.factions.f5.accounts.real,
    sectors: w.factions.f5.accounts.sectors,
    world: 0,
    total: Array(12).fill(0),
    sites: [],
    adopted: [],
    orders: 0,
    served: 0,
    quality: 0,
    expenses: 0,
    household: 0,
    output: 0,
    clients: 0,
    bought: 0,
    exports: 0,
    imports: 0,
    office: 0,
    housing: 0,
  }
  for (const a of Object.values(w.bodyAccounts)) {
    row.world += a.real
    a.sectors?.forEach((n, i) => (row.total[i] += n))
  }
  for (const b of Object.values(w.bases)) {
    const p = b.plant
    if (!p || b.status === 'abandoned') continue
    if (b.ownerId === 'f5') {
      row.metal += p.made[1]
      for (const [name, x] of Object.entries(b.equipment ?? {})) {
        const k = b.name + '/' + name
        if (prior[k] !== x.levels.automation && x.levels.automation >= 6)
          row.adopted.push([k, x.commissioned, x.levels.automation])
        prior[k] = x.levels.automation
      }
      if (['ムンバイ', 'ニューデリー'].includes(b.name)) {
        const name = b.facilities[1].type,
          x = b.businesses[name]
        row.sites.push({
          name: b.name,
          gear: b.equipment?.[name]?.levels.automation,
          staff: x?.workers,
          unit: p.productionCost?.[1],
          price: p.price[1],
          metal: p.made[1],
          stock: p.stock[1],
          sold: sold.get(b.id) ?? 0,
          soldCost: x?.soldCost,
          revenue: x?.revenue,
          used: p.used[1],
          salesAtBook: x?.revenue / (p.salePrice?.[1] || p.price[1]),
        })
      }
    }
    row.office += b.businessOffice?.outputVolume ?? 0
    row.housing += b.housing?.units ?? 0
    row.household += b.serviceSales ?? 0
    for (const [k, m] of Object.entries(b.serviceMarket ?? {})) {
      const domestic = (m.served - m.remoteIn) * m.price
      row.expenses += domestic + (m.remoteExpense ?? 0)
      row.output += domestic + m.remoteIncome
      row.clients += m.clients?.sales ?? 0
      row.bought += m.clients?.bought ?? 0
      row.exports += m.exports ?? 0
      row.imports += m.imports ?? 0
      if (k === '商業・生活支援') {
        row.orders += m.orders
        row.served += m.served - m.remoteIn + m.remoteOut
        row.quality += (m.served - m.remoteIn + m.remoteOut) * (m.quality ?? 1)
      }
    }
  }
  if (!closing) throw Error('決算計測箇所を確認')
  row.netAtClosing = Object.values(closing).reduce((s, n) => s + n, 0)
  row.removed = Object.keys(closing)
    .filter((id) => !w.bases[id]?.serviceMarket)
    .map((id) => [id, closing[id]])
  closing = undefined
  console.log(JSON.stringify(row))
}
console.error(JSON.stringify(attempts))
