import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'

export async function readSave(path, expected) {
  const bytes = await readFile(path)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (expected && expected !== sha256) throw Error('計測中にセーブが変更されました')
  const { version, world } = JSON.parse(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes)
  if (version !== 3 || !world?.plants || !world.bases || !world.factions ||
      !Number.isInteger(world.rngState) || !Number.isInteger(world.seed) ||
      !Number.isFinite(world.day)) throw Error('Benchは現行のversion 3セーブに対応しています')
  return { world, info: { sha256, seed: world.seed, day: world.day, version } }
}

export function restore(sim, { world, info }) {
  const elapsed = world.day - sim.START_DAY
  if (!Number.isSafeInteger(elapsed) || elapsed < 0) throw Error('セーブの日付が不正です')
  sim.layOutWorld(world)
  sim.upgradeResearchSave(world, info.version)
  return world
}

// Count actual visits, including the item that triggers an early break.
const probes = {
  // Count the completed choice of path, so a renewal falling back to
  // recruitment is counted as a full review only.
  labor: {
    hiringReviews: 'const alternatives = Math.exp((0.5 * logTools) / Math.max(1, occupied))\n',
    renewedShifts: 'reconcileWorkforce(b, force)\n',
  },
  regionalFirms: {
    firmGroups: 'const cursor = group ? books!.start(list, group) : -1\n',
  },
  methods: { equipmentQuotes: 'const groups = methodGroups(name)\n' },
  ground: {
    groundPorts: 'const { b, flow, share } = depot\n',
    groundStocks: 'const owned = merchantOffer(w, b, i)\n',
    groundOffers: 'const seller = sellers[k]\n',
  },
  groundIndex: { groundRoutes: 'for (const id of candidates) {' },
  trade: { resourcePorts: 'for (const b of destinations) {' },
  commerce: {
    productDirect: 'for (let j = 0; j < suppliers.length; j++) {',
    productOffers: 'for (const quote of shortlist(asks, reviewDay, to.id, selected)) {',
  },
  migration: { localTargets: 'for (const target of destinations) {' },
  emigration: {
    hostSearch: 'for (const b of surveyed) {',
    hostOffers: 'for (const h of destinationsToCheck) {',
  },
  frontier: { asteroidSurvey: 'for (const id in asteroids) {' },
  logistics: {
    frontierOrigins: 'for (const origin of portsFor(w, f, ready, proposal.to, false)) {',
    occupancy: 'for (const base of all) {',
    // Charge both the shared catalogue build and each later inquiry.
    frontierBodies: ['for (const id in bodies) {', 'function include(bodyId: string) {'],
  },
  strategy: { frontierScores: '.map((to) => {' },
}

const legacy = {
  groundRoutes: 'for (const id of bucket.ids) {',
  productDirect: 'for (const quote of direct[i]) {',
  occupancy: 'for (const base of baseIndex(w).all) {',
  frontierBodies: 'for (const bodyId in bodies) {',
  resourcePorts: 'for (const b of baseIndex(w).all) {',
  localTargets: 'for (const target of sites) {',
  hostSearch: 'for (const b of baseIndex(w).all) {',
  hostOffers: 'for (const h of hosts) {',
}

// These counts use the same observation point as their denominator.
// Older revisions have no regional wage review and report zero.
const subsets = {
  hiringReviews: { regionalOffers: 'review?.region', regionalPrices: 'review?.region?.market' },
  firmGroups: { sharedWeights: 'commonWeights' },
}

export function scanCounts() {
  return Object.fromEntries(Object.values(probes).flatMap(group =>
    Object.keys(group).flatMap(key => [key, ...Object.keys(subsets[key] ?? {})].map(name => [name, 0]))))
}

// Patch both revisions only in the diagnostic build. Missing probes must
// fail loudly when the target loop changes, never silently report zero.
export function benchPlugin(resume, scans) {
  const missing = new Set(scans ? Object.keys(probes) : [])
  return {
    name: 'bench-save',
    enforce: 'pre',
    transform(source, id) {
      if (resume && id.endsWith('/src/worker/monthlyBench.ts'))
        return source + "\nexport { layOutWorld } from '../sim/shapes'\nexport { upgradeResearchSave } from '../sim/researchSave'\n"
      if (!scans) return
      const file = id.match(/\/src\/sim\/(\w+)\.ts$/)?.[1]
      if (!Object.hasOwn(probes, file)) return
      missing.delete(file)
      for (const [key, current] of Object.entries(probes[file])) {
        const markers = Array.isArray(current) ? current : [current]
        // Both the old auction and the hub inspect physical seller lots.
        if (key === 'groundOffers' && source.includes('nationalMarket('))
          markers.push('(seller, order, limit) => {')
        const targets = legacy[key] && source.includes(legacy[key]) && !markers.some(m => source.includes(m))
          ? [legacy[key]] : markers
        for (const marker of targets) {
          if (source.split(marker).length !== 2) throw Error('走査箇所を特定できません ' + file + '.' + key)
          let probe = ' globalThis.__benchScans.' + key + '++;'
          for (const [name, condition] of Object.entries(subsets[key] ?? {}))
            probe += ' if (' + condition + ') globalThis.__benchScans.' + name + '++;'
          source = source.replace(marker, marker + probe)
        }
      }
      return source
    },
    buildEnd(error) {
      if (!error && missing.size) throw Error('走査対象がありません ' + [...missing])
    },
  }
}

export function scanReport(seed, trial, [a, b]) {
  const labels = {
    regionalOffers: '地域の賃金上乗せ率を適用', regionalPrices: '地域の物価を適用',
    firmGroups: '地域の企業集約', sharedWeights: '設備比率を再利用した企業',
    hiringReviews: '採用の詳細審査', renewedShifts: '雇用契約の簡易更新', equipmentQuotes: '設備更新の見積もり',
    groundStocks: '地上の販売可能量を調べた港',
    groundPorts: '地上の需給準備で調べた港', groundRoutes: '地上の契約索引の照会', groundOffers: '地上の競売の売り手候補',
    resourcePorts: '資源交易の相手港', productDirect: '製品の直送候補', productOffers: '製品の売り手候補',
    localTargets: '天体内移住先', hostSearch: '天体間移住の受入港調査', hostOffers: '出発港別の移住先',
    asteroidSurvey: '小惑星探査', occupancy: '開拓の占有確認', frontierBodies: '開拓候補天体',
    frontierScores: '開拓先の採点', frontierOrigins: '開拓の出発港候補',
  }
  return [
    '### 走査件数（シード ' + seed + '、試行 ' + trial + '）', '',
    '| 対象 | 比較元 | 変更後 | 差（件） |', '|---|---:|---:|---:|',
    ...Object.keys(scanCounts()).map(key =>
      '| ' + [labels[key], a.scans[key], b.scans[key], b.scans[key] - a.scans[key]].join(' | ') + ' |'),
    '',
  ].join('\n')
}
