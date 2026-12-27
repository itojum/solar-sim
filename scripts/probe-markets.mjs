// リポジトリ直下で node scripts/probe-markets.mjs saves/seed{2026,0,1}-{20,100,200}.json.gz
// 各セーブの直後から360日、同じプロセスで順に計算する。速度は測らない。
// Vite がシミュレーションを読み込む際だけ計数を挿入する。元のファイルは不変。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { build } from 'vite'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const files = process.argv.slice(2)
if (!files.length) throw Error('simulate のセーブを指定してください')
const root = resolve('.')

// 各印は一つの文かループ本体の先頭を表す。コードが変われば黙って0にせず失敗する。
// 供給元と買い手があるとき、国外同士と地球内の内数、国の有向組の種類も記録する。
const hooks = {
  regionalProduction: [
    [
      'const population = sites.reduce((n, b) => n + b.population, 0)',
      'districtClosings',
    ],
    [
      [
        'function newDistrict(sites: Base[]): District {',
        'export function openDistrict(sites: Base[]): District {',
      ],
      'newDistricts',
    ],
  ],
  portQuotes: [
    [
      'export function shortage(b: Store, i: number, pending = 0) {',
      'quantityChecks',
    ],
    ['export function surplus(b: Port, i: number) {', 'surplusChecks'],
    ['export function askPrice(b: Port, i: number) {', 'askChecks'],
    ['export function bidPrice(b: Store, i: number) {', 'bidChecks'],
  ],
  regionalFirms: [
    [
      'export function prepareRegionalFirms(market: Base, sites: Base[]) {',
      'branchClosings',
    ],
    [
      [
        'function registerBranches(sites: Base[]): Register {',
        'const books: Record<string, Business> = {}',
      ],
      'newRegisters',
    ],
    ['function combine(list: Branch[]) {', 'pooledFirms'],
    ['for (const part of list) {', 'pooledBranches'],
  ],
  labor: [
    ['export function recruit(b: Base, automation: number) {', 'recruitments'],
    ['if (employed > force) {', 'workforceCuts'],
    ['Object.values(b.businesses)', 'workforceSorts'],
  ],
  ground: [
    [
      'for (const seller of sellers) {',
      'groundCandidates',
      'seller.depot.b, order.depot.b',
    ],
    [
      'const q = quote(w, seller, order, i)',
      'groundSpotQuotes',
      'seller.depot.b, order.depot.b',
    ],
    [
      'const q = quote(w, source, order, i, a)',
      'groundContractQuotes',
      'source.depot.b, order.depot.b',
    ],
  ],
  commerce: [
    ['for (const b of baseIndex(w).all) fillDepot(w, b)', 'closings'],
    ['for (const quote of direct[i]) {', 'directCandidates', 'quote.from, to'],
    [
      'for (const quote of shortlist(asks, reviewDay, to.id)) {',
      'shortlistCandidates',
      'quote.from, to',
    ],
    ['const r = cargoRoute(w, from, to)', 'goodsRoutes', 'from, to'],
  ],
  resale: [
    [
      'const afterDuty = price / (1 + tariff(w, b.ownerId, outlet.ownerId, i))',
      'resaleAssessments',
      'b, outlet',
    ],
    [
      'gross = 1 + tariff(w, from.ownerId, to.ownerId, i),\n) {',
      'shippingEstimates',
      'from, to',
    ],
  ],
  trade: [
    ['for (const id in w.bases) {', 'resourceScans', 'a, w.bases[id]'],
    ['const give = offer(w, a, b)', 'resourceCandidates', 'a, b'],
    [
      'const route = cargoRoute(w, origin, target)',
      'resourceRoutes',
      'origin, target',
    ],
    ['for (const id of ids) {', 'spotShipScans'],
    ['while (book.read < ids.length) {', 'renewalShipScans'],
  ],
  haul: [
    [
      'export function cargoRoute(w: World, a: Base, b: Base, urgent = false) {',
      'allCargoRoutes',
      'a, b',
    ],
    [
      'function quote(existing: ParkedHull, home: Route, port?: Base, hop?: Route) {',
      'hullQuotes',
    ],
  ],
  exports: [
    [
      'for (const buyer of shortlist(buyers, w.day, from.id)) {',
      'mineralInquiries',
      'from, buyer.port',
    ],
  ],
  processing: [
    [
      'for (const offer of shortlist(offers, w.day, port.id)) {',
      'processingInquiries',
      'offer.from, port',
    ],
  ],
  tariff: [
    [
      'export function tariff(w: World, seller: string, buyer: string, item: number) {',
      'tariffLookups',
    ],
    ['if (seller === buyer) return 0', 'foreignTariffLookups'],
    [
      ['book.sellers.set(seller, row)', 'buyers.set(buyer, row)'],
      'tariffPairCacheMisses',
    ],
    [
      'ordinaryTariff(w, f, item) * concession(w, key, buyer, item, status)',
      'dutyCalculations',
    ],
  ],
  treaties: [
    ['for (const key of keys) {', 'treatyPairs'],
    [
      'if (!volume && !level && (old?.waitUntil ?? 0) <= w.day) continue',
      'treatyNegotiations',
    ],
  ],
}
const counters = new Map()
for (const list of Object.values(hooks)) {
  for (const [, name, legs] of list)
    counters.set(name, {
      all: 0,
      foreign: 0,
      earth: 0,
      pairs: legs ? new Set() : null,
    })
}
// 月内に最初にこの組を照会した処理だけに、新規登録を帰属させる。
let firstLookups
let site
function hit(name, a, b) {
  if (name === 'tariffLookups') {
    site = globalThis.__marketCaller
    globalThis.__marketCaller = undefined
  }
  if (name === 'tariffPairCacheMisses') {
    if (!site) throw Error('関税の呼出元を特定できません')
    firstLookups[site] = (firstLookups[site] ?? 0) + 1
  }
  const entry = counters.get(name)
  entry.all++
  if (!entry.pairs) return
  if (a.bodyId === 'earth' && b.bodyId === 'earth') entry.earth++
  if (a.ownerId !== b.ownerId) {
    entry.foreign++
    entry.pairs.add(a.ownerId + '/' + b.ownerId)
  }
}

const transformed = new Set()
const instrument = {
  name: 'market-counts',
  enforce: 'pre',
  transform(source, id) {
    if (!id.startsWith(join(root, 'src/sim/'))) return
    const file = basename(id, '.ts')
    if (file === 'index')
      return (
        source +
        "\nexport { layOutWorld } from './shapes'\nexport { upgradeResearchSave } from './researchSave'\n"
      )
    for (const [pattern, name, legs] of hooks[file] ?? []) {
      // #120 のソースでも同じ印を一意に見つけられるようにする。
      const matches = [pattern].flat().filter((m) => source.includes(m))
      if (matches.length !== 1)
        throw Error(file + '.ts で ' + name + ' を特定できません')
      const mark = matches[0]
      const parts = source.split(mark)
      if (parts.length !== 2)
        throw Error(file + '.ts で ' + name + ' を特定できません')
      const call =
        'globalThis.__marketHit("' + name + '"' + (legs ? ',' + legs : '') + ')'
      // 給与順のソートは条件式の片側。式が実際に評価された時だけ数える。
      const tagged =
        name === 'workforceSorts'
          ? '(' + call + ', ' + mark + ')'
          : mark + '\n;' + call + '\n'
      source = parts[0] + tagged + parts[1]
      transformed.add(name)
    }
    // 各関税照会の直前に呼出元を記録する。関税算出は同期処理で、
    // tariff 内から別の関税照会を行うことはない。
    if (source.includes('tariff(w,'))
      return source.replaceAll(
        'tariff(w,',
        '(globalThis.__marketCaller = "' + file + '", tariff)(w,',
      )
    if (Object.hasOwn(hooks, file)) return source
  },
}

function snapshot(w) {
  const states = Object.values(w.factions).filter((f) => !f.mergedInto)
  const sites = Object.values(w.bases).filter((b) => b.status !== 'abandoned')
  const regions = new Set(sites.map((b) => b.ownerId + '/' + b.bodyId))
  return {
    countries: states.length,
    independent: states.filter((f) => !f.overlordId).length,
    regions: regions.size,
    bases: sites.length,
    allBases: Object.keys(w.bases).length,
    ships: Object.keys(w.ships).length,
  }
}

const outDir = await mkdtemp(join(root, 'node_modules/.market-probe-'))
try {
  await build({
    root,
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    plugins: [instrument],
    build: {
      ssr: 'src/sim/index.ts',
      outDir,
      emptyOutDir: false,
      rollupOptions: { output: { entryFileNames: 'step.mjs' } },
    },
  })
  if (transformed.size !== counters.size)
    throw Error('計測対象が欠落しています')
  globalThis.__marketHit = hit
  const { step, layOutWorld, upgradeResearchSave } = await import(
    pathToFileURL(join(outDir, 'step.mjs')).href
  )
  for (const path of files) {
    const data = readFileSync(path)
    const {
      world: w,
      version,
      code,
    } = JSON.parse((data[0] === 0x1f ? gunzipSync(data) : data).toString())
    layOutWorld(w)
    upgradeResearchSave(w, version)
    const start = snapshot(w)
    firstLookups = {}
    for (const c of counters.values()) {
      c.all = c.foreign = c.earth = 0
      c.pairs?.clear()
    }
    for (let i = 0; i < 360; i++) step(w)
    const counts = {}
    for (const [name, c] of counters) {
      counts[name] = c.pairs
        ? {
            all: c.all,
            foreign: c.foreign,
            earth: c.earth,
            foreignPairs: c.pairs.size,
          }
        : c.all
    }
    if (counts.closings !== 12) throw Error('決算回数が12回ではありません')
    console.log(
      JSON.stringify({
        save: basename(path),
        code,
        seed: w.seed,
        days: 360,
        start,
        end: snapshot(w),
        counts,
        firstLookups,
        worldHash: createHash('sha256').update(JSON.stringify(w)).digest('hex'),
      }),
    )
  }
} finally {
  delete globalThis.__marketCaller
  delete globalThis.__marketHit
  await rm(outDir, { recursive: true, force: true })
}
