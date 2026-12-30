// Use the same four clock boundaries on both paths, independently of the
// fine-grained diagnostic timers that wrap the Wasm adapter.
import { pathToFileURL } from 'node:url'

export function monthlyProbe() {
  let seen = false
  return {
    name: 'bench-monthly',
    enforce: 'pre',
    transform(source, id) {
      if (id.endsWith('/src/wasm/bench.ts'))
        return source + "\nexport { layOutWorld } from '../sim/shapes'\n"
      if (!id.endsWith('/src/sim/index.ts')) return
      function insert(anchor, code) {
        if (source.split(anchor).length !== 2)
          throw Error('月次比較の計測位置を確認してください ' + anchor)
        source = source.replace(anchor, () => code)
      }
      const start = 'if (!slot) closeMonth(w, cycle)'
      insert(start, `if (!slot) {
        const probe = globalThis.__monthly
        const started = performance.now()
        closeMonth(w, cycle)
        probe.close = performance.now() - started
        probe.calls++
      }`)
      const production = (source.includes('const reports = productionMonth(') ? 'const reports = ' : '') +
        'productionMonth(w, cycle, false, openProductionMonth(w))'
      insert(production, `const started = performance.now()
        ${production}
        globalThis.__monthly.production = performance.now() - started`)
      const sales = 'postMonthlySales(w, () => {'
      insert(sales, 'const trading = performance.now()\n  ' + sales)
      insert('reviewSalvage(w)', 'globalThis.__monthly.trade = performance.now() - trading\n  reviewSalvage(w)')
      seen = true
      return source
    },
    buildEnd(error) {
      if (!error && !seen) throw Error('月次決算の計測位置が不足しています')
    },
  }
}

// Load two independent module instances. In particular, do not share
// cached rosters or a selected engine, and do not time parsing or layout.
export async function pairedMonths(bundle, bytes) {
  const url = pathToFileURL(bundle).href
  const sides = []
  for (const key of ['ts', 'mixed']) {
    const sim = await import(url + '?monthly=' + key)
    const engine = key === 'mixed' ? sim.createEngine(bytes) : undefined
    sim.setEngine(engine)
    sides.push({ key, sim, engine })
  }
  return (saved, index) => {
    const result = {}
    try {
      for (const { key, sim, engine } of index % 2 ? sides.toReversed() : sides) {
        const w = JSON.parse(saved)
        sim.layOutWorld(w)
        const day = w.day, runs = engine?.production.runs
        const clock = globalThis.__monthly = { calls: 0 }
        for (let i = 0; i < 30; i++) sim.step(w)
        if (w.day !== day + 30 || clock.calls !== 1 ||
            (engine && engine.production.runs !== runs + 1))
          throw Error('月次比較の経過日数または実行回数が不正です')
        const { production, trade, close } = clock
        result[key] = { production, trade, close }
      }
      return result
    } finally {
      delete globalThis.__monthly
    }
  }
}

export function pairedReport(rows) {
  if (!rows.length || !rows.some(row => row.pair)) return []
  if (!rows.every(row => row.pair?.ts && row.pair?.mixed))
    throw Error('月次比較の片側が不足しています')
  function means(key) {
    const totals = { production: 0, trade: 0, other: 0, close: 0 }
    for (const { pair } of rows) {
      const { production, trade, close } = pair[key]
      if (![production, trade, close].every(v => Number.isFinite(v) && v >= 0) ||
          !close || production + trade > close + 1e-6)
        throw Error('月次比較の区間が不正です')
      totals.production += production
      totals.trade += trade
      totals.other += Math.max(0, close - production - trade)
      totals.close += close
    }
    for (const field in totals) totals[field] /= rows.length
    return totals
  }
  const ts = means('ts'), mixed = means('mixed')
  function line(name, key) {
    const delta = mixed[key] - ts[key]
    const change = ts[key] > 0 ? (-100 * delta / ts[key]).toFixed(2) + '%' : '—'
    return '| ' + name + ' | ' + ts[key].toFixed(3) + ' | ' + mixed[key].toFixed(3) +
      ' | ' + delta.toFixed(3) + ' | ' + change + ' |'
  }
  return [
    '',
    '### 同一セーブでの月次決算1回の比較',
    '',
    '変更後の同じコードで、各期の開始状態を両版でそろえて30日進め、実行順を交互に入れ替えた。両版とも日次はTS。月末の経過時間だけを各' +
      rows.length + '回で算術平均した。単位はms/回。',
    '',
    '| 区間 | TS単独 | Wasm有効 | 差（有効 − TS） | TS比短縮率 |',
    '|---|---:|---:|---:|---:|',
    line('月次決算全体', 'close'),
    line('生産・拠点の決算', 'production'),
    line('商取引・会計', 'trade'),
    line('その他の月次処理', 'other'),
    '',
    '短縮率は1 − Wasm有効版の平均 ÷ TS単独版の平均。負の値は増加。両版で同じ計測位置を使う。入出力の詳細計測とは独立した試行で、実装開始時のmainとのCPU時間比較には使用しない。',
    '',
  ]
}
