// The probe observes one call per close. Aggregate raw durations, never
// per-seed medians or the individual percentages of unequal length months.
export function monthlyAverages(rows) {
  if (!rows.length || rows.every(row => row.close === undefined)) return
  const sums = { orders: 0, input: 0, run: 0, output: 0, settle: 0, close: 0 }
  for (const row of rows) {
    for (const key of Object.keys(sums)) {
      const value = row[key]
      if (!Number.isFinite(value) || value < 0) throw Error('月次内訳の値が不正です ' + key)
      sums[key] += value
    }
    const measured = row.orders + row.input + row.run + row.output + row.settle
    if (!(row.close > 0) || measured > row.close + 1e-6)
      throw Error('月次内訳の合計が決算時間の範囲外です')
  }
  const exchange = sums.input + sums.output
  const batch = exchange + sums.run
  const other = Math.max(0, sums.close - sums.orders - batch - sums.settle)
  const result = { ...sums, exchange, batch, other }
  for (const key of Object.keys(result)) result[key] /= rows.length
  return result
}

export function monthlyAverageReport(rows) {
  const a = monthlyAverages(rows)
  if (!a) return []
  const share = (n, d) => d ? (100 * n / d).toFixed(2) + '%' : '—'
  const row = (name, key, part = false) => '| ' + name + ' | ' + a[key].toFixed(3) +
    ' | ' + share(a[key], a.close) + ' | ' + (part ? share(a[key], a.batch) : '—') + ' |'
  return [
    '',
    '### 月次決算1回の平均内訳（日次TS・月次Wasm）',
    '',
    '本計測後の別計測 ' + rows.length + ' 回の合計経過時間を実行回数で割った算術平均。月次決算1回につき全地域でWasmを1回呼ぶ。',
    '',
    '| 区間 | 平均 ms/回 | 月次決算比 | 入力・実行・出力の3区間内 |',
    '|---|---:|---:|---:|',
    row('受注・需要予測', 'orders'),
    row('入力準備', 'input', true),
    row('Wasm呼び出しと計算', 'run', true),
    row('書き戻し', 'output', true),
    row('習熟・設備購入などの決済', 'settle'),
    row('その他の月次処理', 'other'),
    row('月次決算全体', 'close'),
    row('内数　入出力小計（入力準備＋書き戻し）', 'exchange', true),
    row('内数　Wasm関連合計（入出力＋呼び出しと計算）', 'batch', true),
    '',
    '入力準備と書き戻しにはデータ加工や反映を含む。その他は決算全体から上の5区間を引いた残り。小計と合計は丸める前に計算し、決算全体には重ねて加えない。',
    '割合は区間の合計時間から算出する。移植した機能数の割合や、性能判定に使うCPU時間の削減率とは別の指標。日次処理と当番国の計画は含めない。',
    '',
  ]
}
