// One observation per simulation day, after cancellations and new bookings.
// Keep only departures, then walk backwards to find each port pair's next trade.
export function departureOverlap() {
  const departures = []
  let tradeLegs = 0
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
      departures.push({ ports, day: w.day, passengers: migrant ? s.passengers : 0 })
    }
  }

  function result(endDay) {
    const windows = [0, 7, 30, 60].map(waitDays => ({
      waitDays, legs: 0, matchedLegs: 0, passengers: 0, matchedPassengers: 0,
    }))
    const next = new Map()
    // Register all trades on a day before checking that day's migration.
    for (let end = departures.length; end > 0;) {
      const day = departures[end - 1].day
      let start = end
      while (start && departures[start - 1].day === day) {
        const d = departures[--start]
        if (!d.passengers) next.set(d.ports, day)
      }
      for (let i = start; i < end; i++) {
        const { ports, passengers } = departures[i]
        if (!passengers) continue
        const wait = (next.get(ports) ?? Infinity) - day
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
    return { tradeLegs, windows }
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
  ].join('\n')
}
