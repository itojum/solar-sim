// Boundaries in the diagnostic bundle only. Never time individual products
// or cities: the instrumentation itself would scale with the population.
const boundaries = [
  ['start', '日初・地上輸送', 'export function step(w: World) {', true],
  ['economy', '拠点経済・文化人口・造船', '  let yards: Base[] | undefined'],
  ['voyages', '船の到着・旅客移動', '  const { ports, passengers } = checkVoyages(w)'],
  ['closing', '月次決算の判定・実行', '  if (!slot) closeMonth(w, cycle)'],
  ['schedule', '国家の更新順・準備', '  let limit = slot'],
  ['research', '復旧・研究・開拓調査', '    reviewRecovery(w, f, homes)'],
  ['sites', '拠点更新・建設・補給・交換', '    let changed = false'],
  ['expansion', '入植計画', '    expand(w, f, current)'],
  ['diplomacy', '外交', '    diplomacy(w, f, current)'],
  ['migration', '旅客便・移民', '    scheduleTravel(w, f, current)'],
]

export function dayProbes(insert) {
  for (const [key, , marker, after] of boundaries)
    insert(marker, key, after, 'daily')
  insert('    emigrate(w, f, current)', 'schedule', true, 'daily')
  insert('  withShipIds(w, slot ? finish : () => withWorkplaces(finish), slot)', 'end', true, 'daily')
}

export function dayProfile(now) {
  const rows = Object.fromEntries(boundaries.map(([key]) => [key, { calls: 0, ms: 0 }]))
  let current
  let since
  function daily(key) {
    const time = now()
    if ((key === 'start') === !!current)
      throw Error('日次診断の開始・終了の順序が不正です')
    if (current) {
      current.calls++
      current.ms += time - since
    }
    current = key === 'end' ? undefined : rows[key]
    if (!current && key !== 'end') throw Error('日次診断の区間が不正です')
    since = time
  }
  function result(days) {
    if (current || (days !== undefined && rows.start.calls !== days))
      throw Error('日次診断の日数が一致しません')
    return rows
  }
  return { daily, result }
}

export function dayReport(a, b) {
  if (!a?.start.calls || !b?.start.calls) return ''
  return [
    '### 日次進行の内訳（進行側の累計ミリ秒）',
    '月次決算は次表の親区間。計測のための処理を含む参考値。',
    '',
    '| 区間 | 元の回数 | 変更後の回数 | 元の時間 | 変更後の時間 | 差 |',
    '|---|---:|---:|---:|---:|---:|',
    ...boundaries.map(([key, label]) => '| ' + [
      label, a[key].calls, b[key].calls, a[key].ms.toFixed(2), b[key].ms.toFixed(2),
      (b[key].ms - a[key].ms).toFixed(2),
    ].join(' | ') + ' |'),
  ].join('\n')
}
