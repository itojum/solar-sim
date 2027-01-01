// One observation per simulation day, after cancellations and new bookings.
// Keep only departures, then walk backwards to find each port pair's next trade.
export function departureOverlap() {
  const departures = []
  let tradeLegs = 0
  const actual = { mixedLegs: 0, mixedPassengers: 0, feederLegs: 0, feederPassengers: 0 }
  function observe(w) {
    for (const id in w.ships) {
      const s = w.ships[id]
      const r = s.route
      if (!r || r.from === r.to || !(r.depart > w.day - 1 && r.depart <= w.day)) continue
      const migrant = s.travel === 'migration' && !s.evacuation && s.passengers > 0
      const trade = s.trade && !s.travel && !s.returning
      if (!(migrant || trade) || !s.originId || !s.targetId) continue
      const ports = JSON.stringify([s.originId, s.targetId])
      if (trade) tradeLegs++
      if (migrant && s.parcels?.length) {
        actual.mixedLegs++
        actual.mixedPassengers += s.passengers
      }
      if (migrant && s.passengerHomeId && s.passengerHomeId !== s.originId) {
        actual.feederLegs++
        actual.feederPassengers += s.passengers
      }
      const region = JSON.stringify([r.from, s.targetId, s.ownerId])
      departures.push({ ports, region, day: w.day, passengers: migrant ? s.passengers : 0 })
    }
  }

  function match(endDay, key, reverse) {
    const windows = [0, 7, 30, 60].map(waitDays => ({
      waitDays, legs: 0, matchedLegs: 0, passengers: 0, matchedPassengers: 0,
    }))
    const next = new Map()
    // Register all carriers before checking demand for that day.
    for (let end = departures.length; end > 0;) {
      const day = departures[end - 1].day
      let start = end
      while (start && departures[start - 1].day === day) {
        const d = departures[--start]
        if (!!d.passengers === reverse) next.set(d[key], day)
      }
      for (let i = start; i < end; i++) {
        const d = departures[i]
        const { passengers } = d
        if (!!passengers === reverse) continue
        const wait = (next.get(d[key]) ?? Infinity) - day
        for (const row of windows) {
          if (day + row.waitDays > endDay) continue
          row.legs++
          row.passengers += passengers
          if (wait <= row.waitDays) {
            row.matchedLegs++
            row.matchedPassengers += passengers
          }
        }
      }
      end = start
    }
    return windows
  }
  function result(endDay) {
    return { tradeLegs, actual, windows: match(endDay, 'ports', false),
      nearby: match(endDay, 'region', false),
      cargo: match(endDay, 'ports', true).map(({ waitDays, legs, matchedLegs }) =>
        ({ waitDays, legs, matchedLegs })) }
  }
  return { observe, result }
}

export function overlapReport(seed, trial, pair) {
  const ratio = (n, total) => total ? n + '/' + total + '（' + (100 * n / total).toFixed(2) + '%）' : '0/0（対象なし）'
  return [
    '### 天体間の交易便と民間移住の一致率（シード ' + seed + '、試行 ' + trial + '）', '',
    '同じ発着港・同じ向きで、移住出発日から待てる日数内に交易便がある割合。期間末の観測不足分は分母から除外。客室・積載余力は未考慮。', '',
    '| 版 | 期間中の交易便 | 待てる日数 | 一致便/移住便 | 一致人数/移住者 |', '|---|---:|---:|---:|---:|',
    ...pair.flatMap(({ overlap }, side) => overlap.windows.map(row =>
      '| ' + [side ? '変更後' : '比較元', overlap.tradeLegs, row.waitDays || '当日',
        ratio(row.matchedLegs, row.legs), ratio(row.matchedPassengers, row.passengers)].join(' | ') + ' |')),
    '',
    '同じ到着港で出発港だけを同一天体・同一運航国に緩和した比較と、交易便が同じ発着港の移住便を待つ比較。', '',
    '| 版 | 日数 | 別港も可（便） | 別港も可（人） | 移住便を待つ交易便 |', '|---|---:|---:|---:|---:|',
    ...pair.flatMap(({ overlap }, side) => overlap.nearby.map((row, i) =>
      '| ' + [side ? '変更後' : '比較元', row.waitDays || '当日',
        ratio(row.matchedLegs, row.legs), ratio(row.matchedPassengers, row.passengers),
        ratio(overlap.cargo[i].matchedLegs, overlap.cargo[i].legs)].join(' | ') + ' |')),
    '',
    '| 実際の出発 | 製品混載便 | 同乗者 | 別港乗船便 | 別港乗船者 |', '|---|---:|---:|---:|---:|',
    ...pair.map(({ overlap: { actual: a } }, side) =>
      '| ' + [side ? '変更後' : '比較元', a.mixedLegs, a.mixedPassengers, a.feederLegs, a.feederPassengers].join(' | ') + ' |'),
    '',
  ].join('\n')
}
