// 計算時間の内訳。V8のCPUプロファイラで一定間隔に実行中の関数を調べる。
// シミュレーションには手を加えないため、計算結果は変わらない。
import { readFileSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { SourceMap } from 'node:module'

export async function profile(mapFile, run) {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.setSamplingInterval', { interval: 2000 })
  await session.post('Profiler.start')
  run()
  const { profile } = await session.post('Profiler.stop')
  session.disconnect()
  return summarize(
    profile,
    new SourceMap(JSON.parse(readFileSync(mapFile, 'utf8'))),
  )
}

export function summarize({ nodes, samples, timeDeltas }, map) {
  // バンドル内の位置から元のファイルを引く。
  const origin = ({ url, lineNumber, columnNumber }) =>
    url.endsWith('sim.mjs')
      ? (map
          .findEntry(lineNumber, columnNumber)
          .originalSource?.replace(/^(\.\.\/)+/, '') ?? '')
      : ''
  const byId = new Map(nodes.map((n) => [n.id, { ...n, ms: 0 }]))
  samples.forEach((id, i) => (byId.get(id).ms += timeDeltas[i] / 1000))
  const add = (map, key, ms) => map.set(key, (map.get(key) ?? 0) + ms)
  const lines = new Map(),
    phases = new Map(),
    branches = new Map(),
    details = new Map(),
    monthlyWasm = new Map(),
    modules = new Map(),
    functions = new Map()
  let total = 0, closing = 0, production = 0, stages = 0
  function visit(node, parent, phase, branch, detail, stage, inClose = false) {
    const module = origin(node.callFrame)
    const name = node.callFrame.functionName || '(無名)'
    // stepと日次処理の後半が直接呼ぶ関数を1つの処理とみなす。その外側は統計と保存。
    if (name === 'simulate') phase = '統計・検査・保存'
    else if (parent === 'simulate' && name === 'createWorld')
      phase = '世界の生成'
    else if (phase !== '世界の生成') {
      // Keep the daily phases comparable across the engine guard.
      // facilities.ts has a different advance() inside a monthly phase.
      if (
        phase && (name === 'step' || name === 'finishDay' ||
          (parent === 'withDailyTS' && name === 'advance'))
      ) phase = 'step自身'
      else if (
        parent === 'step' || parent === 'finishDay' ||
        (parent === 'advance' && phase === 'step自身') ||
        parent === 'closeMonth' || parent === 'settleMonth'
      ) phase = name
      // 伝票の再利用は市場、二国間取引、決算のすべてを包む。
      // 集計の単位はこのラッパーを導入する前と同じにする。
      else if (
        phase === 'postMonthlySales' &&
        (name === 'withTariffBook' ||
          name === 'updateBilateralTrade' ||
          name === 'closeAccounts')
      )
        phase = name
      // TS版の取引相手別の加算は決算伝票の巡回内に移った。
      else if (
        (phase === 'postMonthlySales' && name === 'openBilateralTrade') ||
        (phase === 'closeAccounts' && name === 'postTrade' && module.endsWith('sovereignty.ts'))
      )
        phase = 'updateBilateralTrade'
      // 関税表を共有しても、市場と輸出照会の時間は個別に追う。
      else if (
        (phase === 'withTariffBook' || phase === 'postMonthlySales') &&
        (name === 'commerce' || name === 'surveyExports')
      )
        phase = name
    }
    // Preserve the enclosing close even when a child takes over the
    // phase label. Rehearsal during world creation is not a regular close.
    if (phase !== '世界の生成' && (name === 'closeMonth' || name === 'settleMonth'))
      inClose = true
    if (name === '(garbage collector)') phase = 'メモリの回収'
    // Attribute each sample once, to the first call below the monthly loop.
    // Ignore the loan-index wrapper above both loops and separate GC.
    if (parent === 'produce' || parent === 'clearMarket')
      branch = parent + ' → ' + name + (module ? ' ' + module : '')
    // One level below the largest monthly branches. Count each sample
    // once in this table, including descendants, excluding GC.
    if (!detail && ['groundMarket', 'manufacture', 'reviewRegionalFirms', 'recruit'].includes(parent))
      detail = parent + ' → ' + name + (module ? ' ' + module : '')
    // These frames are a subset of monthly production. In particular,
    // finishProduction includes TS learning and settlement, not just copies.
    if (!stage && phase === 'productionMonth') {
      if (parent === 'manufacture' &&
          ['prepareDemand', 'prepareProduction', 'prepareMonthlyBatch'].includes(name))
        stage = '入力の準備'
      else if (parent === 'produce' && name === 'run' && module.endsWith('wasm/engine.ts'))
        stage = 'Wasm呼び出しと実行'
      else if ((parent === 'produce' && name === 'finishProduction') ||
               (parent === 'distributeProduction' && name === 'postSites'))
        stage = '生産結果の反映・習熟・決済'
    }
    if (phase && node.ms) {
      if (inClose && phase !== 'メモリの回収') {
        closing += node.ms
        if (phase === 'productionMonth') {
          production += node.ms
          if (stage) {
            add(monthlyWasm, stage, node.ms)
            stages += node.ms
          }
        }
      }
      if (detail && phase !== 'メモリの回収') add(details, detail, node.ms)
      if (branch && phase !== 'メモリの回収') add(branches, branch, node.ms)
      // V8 reports one-based generated lines without a column. Use the
      // last mapping on that line, never one carried over from a prior line.
      if (module) {
        for (const { line, ticks } of node.positionTicks ?? []) {
          const entry = map.findEntry(line - 1, Number.MAX_SAFE_INTEGER)
          if (entry.generatedLine !== line - 1 || !entry.originalSource) continue
          const path = entry.originalSource.replace(/^(\.\.\/)+/, '')
          add(lines, name + ' ' + path + ':' + (entry.originalLine + 1), ticks)
        }
      }
      total += node.ms
      add(phases, phase, node.ms)
      add(modules, module || 'Node.js', node.ms)
      add(functions, name + (module ? ' ' + module : ''), node.ms)
    }
    for (const id of node.children ?? []) visit(byId.get(id), name, phase, branch, detail, stage, inClose)
  }
  visit(byId.get(nodes[0].id))
  const top = (map, count) =>
    [...map]
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([name, ms]) => ({
        name,
        seconds: Math.round(ms / 10) / 100,
        pct: Math.round((1000 * ms) / total) / 10,
      }))
  return {
    lines: [...lines].sort((a, b) => b[1] - a[1]).slice(0, 20),
    phases: top(phases, 15),
    branches: top(branches, 20),
    details: top(details, 20),
    monthlyWasm: top(monthlyWasm, 3),
    // Retain unrounded sample weights for the three different denominators.
    closingMs: { total, closing, production, stages, run: monthlyWasm.get('Wasm呼び出しと実行') ?? 0 },
    modules: top(modules, 10),
    functions: top(functions, 10),
  }
}

// Sample separately so allocation tracking cannot distort the CPU profile.
// Include short-lived objects even when a collection precedes stopSampling.
export async function allocations(mapFile, run) {
  const session = new Session()
  session.connect()
  try {
    await session.post('HeapProfiler.startSampling', {
      samplingInterval: 32768,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    })
    run()
    const { profile } = await session.post('HeapProfiler.stopSampling')
    return allocationRows(
      profile.head,
      new SourceMap(JSON.parse(readFileSync(mapFile, 'utf8'))),
    )
  } finally {
    session.disconnect()
  }
}

export function allocationRows(root, map) {
  const bytes = new Map()
  let total = 0
  function visit({ callFrame, selfSize, children }, caller) {
    const { functionName, url, lineNumber, columnNumber } = callFrame
    if (url.endsWith('sim.mjs')) {
      const path = map.findEntry(lineNumber, columnNumber).originalSource
      caller = (functionName || '(無名)') + ' ' + (path?.replace(/^(\.\.\/)+/, '') ?? url)
    }
    if (caller && selfSize) {
      bytes.set(caller, (bytes.get(caller) ?? 0) + selfSize)
      total += selfSize
    }
    for (const child of children ?? []) visit(child, caller)
  }
  visit(root)
  return [...bytes].sort((a, b) => b[1] - a[1]).slice(0, 15)
    .map(([name, size]) => ({ name, pct: Math.round(1000 * size / total) / 10 }))
}
