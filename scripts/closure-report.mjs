// One observation per town. A simultaneous shutdown of several plants
// shares the same local labour market and cannot be counted independently.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function report(rows) {
  const towns = new Map()
  for (const row of rows) {
    const key = row.seed + '/' + row.id
    if (!towns.has(key)) towns.set(key, new Map())
    const history = towns.get(key)
    if (history.has(row.period))
      throw new Error('Duplicate town and period: ' + key)
    history.set(row.period, row)
  }
  const studies = []
  let excluded = 0
  for (const history of towns.values()) {
    for (let t = 13; t <= 37; t++) {
      const event = history.get(t)
      if (!event?.closures.some((c) => c.dismissed > 0)) continue
      const window = Array.from({ length: 25 }, (_, i) =>
        history.get(t + i - 12),
      )
      if (window.some((row) => !row)) {
        excluded++
        break
      }
      function mean(start, end) {
        const part = window.slice(start + 12, end + 13)
        const avg = (key) =>
          part.reduce((total, row) => total + row[key], 0) / part.length
        return {
          unemployment: avg('unemployment'),
          switches: avg('switches'),
          taxCr: avg('taxCr'),
          out: avg('out'),
          netOut: avg('out') - avg('incoming'),
        }
      }
      const before = mean(-12, -1)
      const changes = [
        [1, 3],
        [4, 6],
        [7, 12],
      ].map(([start, end]) => {
        const current = mean(start, end)
        return Object.fromEntries(
          Object.keys(before).map((k) => [k, current[k] - before[k]]),
        )
      })
      studies.push({
        event,
        before,
        changes,
        repeat: window.slice(13).some((row) => row.closures.length > 0),
      })
      break
    }
  }
  function countsFor(indices) {
    const count = (fn) =>
      studies.filter((s) => indices.every((i) => fn(s.changes[i]))).length
    return {
      higherUnemployment: count((d) => d.unemployment > 0),
      moreSwitches: count((d) => d.switches > 0),
      lowerTax: count((d) => d.taxCr < 0),
      moreDepartures: count((d) => d.out > 0),
      moreNetOut: count((d) => d.netOut > 0),
    }
  }
  const counts = [0, 1, 2].map((i) => countsFor([i]))
  return {
    persistent: countsFor([0, 1, 2]),
    included: studies.length,
    excluded,
    repeated: studies.filter((s) => s.repeat).length,
    counts,
    studies,
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const rows = process.argv.slice(2).flatMap((file) =>
    readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
  )
  console.log(JSON.stringify(report(rows)))
}
