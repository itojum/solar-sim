// 貿易金融の調査（#509）。資金不足で成立しなかった注文を、計算へ影響を与えずに
// 数える。計測用の差し込みはこのスクリプトのビルドだけで行い、src は変えない。
// 参照用のTypeScript経路を使う（Wasm経路と同じ結果になることは通常の試験で確認）。
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { benchPlugin, readSave, restore } from './bench-save.mjs'
import { configureMemory } from './bench-conditions.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    days: { type: 'string', default: '360' },
    // none: 計測のみ、off: 差し込みなし、seller: 輸出側の信用枠を外す、
    // pool: 与信は増やさず、地上市場の品目別の予算枠だけを外す、
    // buyer: 輸入側の売上・自己資本による枠を外す（銀行の現金は残す）、both: 両方
    mode: { type: 'string', default: 'none' },
  },
})
const modes = ['off', 'none', 'seller', 'pool', 'buyer', 'both']
const days = Number(values.days)
if (!positionals[0] || !modes.includes(values.mode) || !Number.isSafeInteger(days) || days < 0)
  throw Error('使い方: node scripts/trade-finance-study.mjs <save.json.gz> [--days 360] [--mode none]')

const T = 'globalThis.__tradeFinance'
const hooks = {
  commerce: [
    ['if (!(funded ? canImport(w, to) : importRoom(w, to))) return false',
      `if (!(funded ? canImport(w, to) : importRoom(w, to))) { studyGate(w, offer, incoming.get(to.id)?.[item] ?? 0, ${T}.desk(w, to, canImport(w, to))); return false }`],
    ['let budget = credit(w, from) - (locked.get(from.ownerId) ?? 0)\n    if (!(budget > 0)) return false',
      `let budget = ${T}.seller ? Infinity : credit(w, from) - (locked.get(from.ownerId) ?? 0)\n    if (!(budget > 0)) { studyGate(w, offer, pending, 'sellerLine'); return false }`],
    ['    if (w.slots) loadSlot(w, key, result, from, to, item)',
      `    ${T}.sent(from, to, item, result.quantity, result.quantity * result.unitPrice)\n    if (w.slots) loadSlot(w, key, result, from, to, item)`],
    ['  const filled = loadPlan?.[42]',
      `  if (!order.convoy) { const full = lot(w, order, days, pending, Infinity); if (full > want) ${T}.lost('sellerLineCut', from, to, item, full - want, (full - want) * askPrice(from, item)) }\n  const filled = loadPlan?.[42]`],
    ['      requestFreighter(w, from, productSize(item, want), r, gain, hullsDue)',
      `      if (gain > 0) ${T}.lost('hull', from, to, item, want, want * askPrice(from, item))\n      requestFreighter(w, from, productSize(item, want), r, gain, hullsDue)`],
    ['  if (!contract) {\n    if (lead',
      `  if (!contract) {\n    if (!lead) ${T}.lost(status === -3 ? 'margin' : status === -4 ? 'sellerLine' : 'fuel', from, to, item, quantity, quantity * askPrice(from, item))\n    if (lead`],
    [null, `
function studyGate(w: World, offer: Offer, pending: number, reason: string) {
  if (offer.convoy) return
  const { from, to, item } = offer
  const r = cargoRoute(w, from, to)
  if (!r) return
  const days = r.arrive - w.day
  const order = { ...offer }
  let quantity = lot(w, order, days, pending, Infinity)
  if (!(quantity > 0)) return
  const filled = loadRatio(productSize(item, quantity), hulls[0])
  if (filled < 1 && patience(days) && !urgent(to, item, pending)) return
  let plan = roundTrip(w, from, to, r, productSize(item, quantity))
  if (!plan) {
    quantity = Math.min(quantity, Math.max(0, ...(from.parked ?? []).map(h => maxQuantity(w.factions[from.ownerId], item, h))))
    plan = quantity > 0 ? roundTrip(w, from, to, r, productSize(item, quantity)) : undefined
  }
  if (!plan) return
  const ship = { kind: 'cargo', ownerId: from.ownerId, originId: from.id, route: r, engine: plan.freighter.engine,
    id: '', bodyId: from.bodyId, name: '', cargo: empty(), passengers: 0, strength: 0, dvLeft: 0 } as Ship
  const { contract } = priceDispatch(w, order, ship, quantity, { ...plan.cost }, Infinity,
    agreement(w, from, to, item), { crew: plan.crewCr, depot: plan.depotCr })
  if (contract) ${T}.lost(reason, from, to, item, quantity, quantity * contract.unitPrice)
}
`],
  ],
  trade: [
    ['    accepted > exportLimit(origin, item, projection.sellPrice) ||\n    invoice > importRoom(w, target)\n  )\n    return',
      `    accepted > exportLimit(origin, item, projection.sellPrice) ||\n    invoice > importRoom(w, target)\n  ) {\n    ${T}.lost(accepted > exportLimit(origin, item, projection.sellPrice) ? 'sellerCash' : ${T}.desk(w, target, importRoom(w, target) > 0), origin, target, item, quantity, invoice)\n    return\n  }`],
    ['  if (!(projection.net > 0) || locked + projection.cost > credit(w, origin))\n    return',
      `  if (!(projection.net > 0) || (!${T}.seller && locked + projection.cost > credit(w, origin))) {\n    if (projection.net > 0) ${T}.lost('sellerLine', origin, target, item, quantity, invoice)\n    return\n  }`],
    ['  const { origin, target, route, cost, order } = leg\n',
      `  const { origin, target, route, cost, order } = leg\n  ${T}.sent(origin, target, resources.indexOf(order.resource), order.cargo[order.resource], leg.invoice)\n`],
  ],
  credit: [
    ['  let cap = bank.equity * 0.25\n', `  let cap = ${T}.buyer && importing ? Infinity : bank.equity * 0.25\n`],
    ['  if (importing && b.office?.last) {', `  if (importing && b.office?.last && !${T}.buyer) {`],
    // 港の与信枠より先に銀行の貸出余力が尽きたかを分ける。
    [null, `
;${T}.binding = (w: World, b: Base) => {
  const f = w.factions[b.ownerId], bank = f.bank, old = bank && merchantLoan(bank, b.id)
  if (!bank) return 'buyerLine'
  if (old?.missed || old?.imports?.[0]?.late) return 'buyerLate'
  const cash = lendingRoom(f) * (1 - bank.stress)
  return purchaseLimit(f, b, bank, old, true) < cash ? 'buyerLine' : 'buyerBank'
}
`],
  ],
  prepayments: [
    ['export function fundShipment(', 'function fundShipmentCore('],
    [null, `
import { canImport, importRoom } from './importFunds'
export function fundShipment(...args: Parameters<typeof fundShipmentCore>) {
  const [w, from, to, c, a] = args
  const bill = c.quantity * c.unitPrice * (1 + tariff(w, from.ownerId, to.ownerId, c.item)) - (a?.deposit ?? 0)
  const loss = !mineProduct(c.item) && c.quantity > exportLimit(from, c.item, c.unitPrice)
  const reason = loss ? 'sellerCash' : ${T}.desk(w, to, canImport(w, to), bill <= importRoom(w, to))
  const ok = fundShipmentCore(...args)
  if (!ok) ${T}.lost(reason, from, to, c.item, c.quantity, c.quantity * c.unitPrice)
  return ok
}
`],
  ],
  ground: [
    ['    const closed = buyer.closed\n', '    studyGround(w, i, q, supply, order, manual, !!terms, contractLimit)\n    const closed = buyer.closed\n'],
    ['          if (!ready) continue', '          if (!ready) { studyGround(w, item, q, lot, order, manualReceipt(order.depot, item), false, Infinity); continue }'],
    ['      noSpotFunds(order, supply, q.columns.unit[q.id], sales ? settlement : buyer.funding.revision)\n    )\n      return',
      '      noSpotFunds(order, supply, q.columns.unit[q.id], sales ? settlement : buyer.funding.revision)\n    ) {\n      studyGround(w, i, q, supply, order, manual, false, Infinity)\n      return\n    }'],
    ['    const from = supply.depot.b,\n      buyer = order.depot,\n      to = buyer.b\n    const p = from.plant\n',
      `    const from = supply.depot.b,\n      buyer = order.depot,\n      to = buyer.b\n    ${T}.sent(from, to, i, amount, amount * price, true)\n    const p = from.plant\n`],
    ['          remaining[i] = order.columns.left[order.id]\n', `          ${T}.close(depot, i, order.columns.left[order.id])\n          remaining[i] = order.columns.left[order.id]\n`],
    ['order.columns.budget[order.id] = depot.allocated?.[i] ??',
      `order.columns.budget[order.id] = ${T}.pool ? Infinity : depot.allocated?.[i] ??`],
    ['  wasmGaps?.flush()\n  return remaining\n', `  ${T}.end(nodes.values(), b => canImport(w, b) ? approvedRoom(w, b) : 0)\n  wasmGaps?.flush()\n  return remaining\n`],
    [null, `
function studyGround(w: World, i: number, q: Quote, supply: Supply, order: Request, manual: boolean, contract: boolean, cap: number) {
  const buyer = order.depot, seller = supply.depot, from = seller.b, to = buyer.b
  const { columns, id, days } = q
  const mass = products[i].mass, left = order.columns.left[order.id]
  let free = supply.columns.left[supply.id]
  if (!contract) {
    if (supply.use >= columns.net[id]) {
      if (i >= 5 && seller.region.sites.length > 1) {
        if (buyer.region !== seller.region) free = Math.min(free, seller.region.inventory - seller.region.need)
      } else free -= supply.keep
    }
    free = exportable(w, from, to, i, free)
  }
  const dock = Math.min(seller.sent, manual ? buyer.manualRoom : buyer.received)
  const open = Math.min(free, left, cap, mass > 0 ? dock / mass : Infinity,
    i < 5 ? to.reserves[resources[i]] - stock(to, i) : Infinity)
  if (!(open > 0) || (buyer.closed && !(Math.min(order.bid, to.plant.price[i]) > columns.landed[id]))) return
  const price = columns.price[id], unit = columns.unit[id]
  const sellable = Math.min(open, exportLimit(from, i, price))
  if (sellable < open) ${T}.short('sellerCash', seller, buyer, i, open - sellable, price, supply)
  if (buyer.closed || !buyer.eligible) {
    ${T}.short(${T}.desk(w, to, false), seller, buyer, i, sellable, price, supply)
    return
  }
  const room = approvedRoom(w, to), budget = contract ? Infinity : order.columns.budget[order.id]
  const offer = days <= 30 && !order.resale && from.ownerId !== to.ownerId ? externalOffer(w, from, to, i, price) : undefined
  const funded = (Math.max(0, Math.min(room, budget)) + (offer?.limit ?? 0)) / unit
  if (funded < sellable) ${T}.short(budget < room ? 'buyerShare' : ${T}.binding(w, to), seller, buyer, i, sellable - funded, price, supply, unit)
}
`],
  ],
}
const pending = new Set(Object.keys(hooks))
const study = {
  name: 'trade-finance-study',
  enforce: 'pre',
  transform(source, id) {
    if (id.endsWith('/src/worker/monthlyBench.ts'))
      return source + "\nexport { products } from '../sim/products'\n"
    const file = id.match(/\/src\/sim\/(\w+)\.ts$/)?.[1]
    if (values.mode === 'off' || !Object.hasOwn(hooks, file)) return
    pending.delete(file)
    for (const [marker, next] of hooks[file]) {
      if (marker === null) { source += next; continue }
      const count = source.split(marker).length - 1
      if (count !== 1) throw Error('差し込み箇所を特定できません ' + file + ' ' + count + ': ' + marker)
      source = source.replace(marker, () => next)
    }
    return source
  },
  buildEnd(error) {
    if (!error && values.mode !== 'off' && pending.size) throw Error('差し込み対象がありません ' + [...pending])
  },
}

// 船便: 同じ月・輸入港・品目の引き合いは理由ごとに最大の1件だけ数え、その月に
// 別の売り手から届けた分を除く。地上: 競売後も残った需要と、売れ残った在庫の
// 両方がある分だけを数える。翌月も続く不足は月ごとに数える。
const report = { lost: {}, sent: {}, capped: { ports: 0, covered: 0, missed: 0, funded: 0 } }
let month = new Map(), shipped = new Map(), ground = new Map(), used = new Map()
let capped = new Map()
const buyers = new Map(), sellers = new Map()
const tally = (table, key, item, quantity, value) => {
  const r = (table[key] ??= { orders: 0, value: 0, base: 0 })
  r.orders++
  r.value += value
  r.base += quantity * prices[item]
}
let prices = []
const scope = (from, to, land) => (land ? 'ground' : 'space') + (from.ownerId === to.ownerId ? 'Domestic' : 'Foreign')
globalThis.__tradeFinance = {
  seller: values.mode === 'seller' || values.mode === 'both',
  buyer: values.mode === 'buyer' || values.mode === 'both',
  pool: values.mode === 'pool',
  // 品目別の枠で見送った分のうち、市場の終了時に残った資金で買えた額。
  end(depots, room) {
    for (const { b } of depots) {
      const missed = capped.get(b.id)
      if (!missed) continue
      const idle = room(b)
      report.capped.missed += missed
      report.capped.funded += Math.min(missed, idle)
      report.capped.ports++
      if (idle >= missed) report.capped.covered++
    }
    capped = new Map()
  },
  desk(w, b, clear, funded) {
    if (b.businesses?.商社?.state === '閉鎖') return 'buyerClosed'
    if (!clear) {
      return (w.external?.debts[b.id] ?? []).some(d => d.due <= w.day && d.balance > 0) ? 'buyerOverdue' : this.binding(w, b)
    }
    return funded ? 'sellerAdvance' : this.binding(w, b)
  },
  lost(reason, from, to, item, quantity, value) {
    const key = reason + '|' + to.id + '|' + item
    const old = month.get(key)
    if (!old || old.value < value) month.set(key, { reason, from, to, item, quantity, value })
  },
  sent(from, to, item, quantity, value, land) {
    tally(report.sent, scope(from, to, land), item, quantity, value)
    if (!land) shipped.set(to.id + '|' + item, (shipped.get(to.id + '|' + item) ?? 0) + quantity)
  },
  short(reason, seller, buyer, item, quantity, price, supply, unit = price) {
    let rows = ground.get(buyer)
    if (!rows) ground.set(buyer, (rows = new Map()))
    const old = rows.get(seller)
    if (!old || old.quantity < quantity) rows.set(seller, { reason, quantity, price, supply, unit })
  },
  close(buyer, item, left) {
    const rows = ground.get(buyer)
    ground.delete(buyer)
    if (!rows) return
    for (const [seller, r] of rows) {
      const key = seller.b.id + '|' + item
      const lot = Math.min(left, r.quantity, Math.max(0, r.supply.columns.left[r.supply.id] - (used.get(key) ?? 0)))
      if (!(lot > 1e-9)) continue
      left -= lot
      used.set(key, (used.get(key) ?? 0) + lot)
      if (r.reason === 'buyerShare') capped.set(buyer.b.id, (capped.get(buyer.b.id) ?? 0) + lot * r.unit)
      record(r.reason, seller.b, buyer.b, item, lot, lot * r.price, true)
    }
  },
}
function record(reason, from, to, item, quantity, value, land) {
  tally(report.lost, reason + ':' + scope(from, to, land), item, quantity, value)
  if (/^buyer/.test(reason)) buyers.set(to.id, (buyers.get(to.id) ?? 0) + value)
  if (/^seller/.test(reason)) sellers.set(from.ownerId, (sellers.get(from.ownerId) ?? 0) + value)
}
function flush() {
  for (const r of month.values()) {
    const quantity = r.reason === 'sellerLineCut' ? r.quantity
      : Math.max(0, r.quantity - (shipped.get(r.to.id + '|' + r.item) ?? 0))
    if (quantity > 1e-9) record(r.reason, r.from, r.to, r.item, quantity, r.value * quantity / r.quantity, false)
  }
  month = new Map(); shipped = new Map(); used = new Map(); ground = new Map()
}

const out = await mkdtemp(join(process.cwd(), 'node_modules/.trade-finance-'))
try {
  await build({
    configFile: false, publicDir: false, logLevel: 'error',
    plugins: [benchPlugin(true, false), study],
    build: { ssr: 'src/worker/monthlyBench.ts', outDir: out, minify: false,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } } },
  })
  configureMemory('shared')
  const sim = await import(pathToFileURL(join(out, 'sim.mjs')).href)
  const save = await readSave(positionals[0])
  const w = restore(sim, save)
  prices = sim.products.map(p => p.price)
  const ctl = new sim.Monthly()
  const year = { real: 0, months: 0 }
  const health = () => {
    const factions = Object.values(w.factions), bases = Object.values(w.bases)
    const sum = (list, f) => list.reduce((s, x) => s + (f(x) ?? 0), 0)
    const shops = bases.flatMap(b => Object.values(b.businesses ?? {}))
    const people = sum(bases, b => b.population)
    return {
      real: sum(factions, f => f.accounts?.real), gdp: sum(factions, f => f.accounts?.gdp),
      poverty: sum(bases, b => b.population * (b.households?.poverty ?? 0)) / people,
      arrears: sum(shops, x => x.arrears), arrearShops: shops.filter(x => x.arrears > 0).length / shops.length,
      equity: sum(factions, f => f.bank?.equity), loans: sum(factions, f => f.bank?.loans),
      crisis: factions.filter(f => f.bank?.crisis).length, factions: factions.length,
      closedDesks: bases.filter(b => b.businesses?.商社?.state === '閉鎖').length,
      desks: bases.filter(b => b.businesses?.商社).length,
      negativeDesks: bases.filter(b => (b.merchants ?? 0) < 0).length,
      unmet: sum(bases, b => sum((w.ground?.flows[b.id]?.unmet ?? []).map((q, i) => q * prices[i]), x => x)),
      ordered: sum(bases, b => sum((w.ground?.flows[b.id]?.ordered ?? []).map((q, i) => q * prices[i]), x => x)),
    }
  }
  const before = health()
  const cpu = process.cpuUsage()
  const averages = {}
  for (let d = 0; d < days; d++) {
    const closing = (w.day - sim.START_DAY) % 30
    ctl.advance(closing, () => sim.step(w))
    if (!closing) {
      flush()
      const h = health()
      year.months++
      for (const key in h) averages[key] = (averages[key] ?? 0) + h[key]
    }
  }
  for (const key in averages) averages[key] /= year.months
  const { user, system } = process.cpuUsage(cpu)
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 8)
  console.log(JSON.stringify({
    seed: save.info.seed, day: save.info.day, days, mode: values.mode, months: year.months,
    cpuSeconds: (user + system) / 1e6,
    hash: createHash('sha256').update(JSON.stringify(sim.exportWorld(w))).digest('hex').slice(0, 16),
    ...report, buyers: top(buyers).map(([id, v]) => [w.bases[id]?.name, v]),
    sellers: top(sellers).map(([id, v]) => [w.factions[id]?.name, v]),
    before, averages,
  }))
} finally {
  await rm(out, { recursive: true, force: true })
}
