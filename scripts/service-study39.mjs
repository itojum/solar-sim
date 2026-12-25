import { pathToFileURL } from 'node:url'
const { createWorld, step, consumerIndex } = await import(
  pathToFileURL(process.argv[2]).href
)
const w = createWorld(+process.argv[3])
let d = 0
for (let y = 2027; y <= 2226; y++) {
  const r = {},
    a = {}
  let p = 0
  for (; d < (Date.UTC(y, 0, 1) - Date.UTC(2026, 0, 1)) / 86400000;) {
    step(w)
    if (++d % 30 || ![2027, 2100, 2200, 2226].includes(y)) continue
    for (const b of Object.values(w.bases)) {
      if (b.status === 'abandoned' || b.unmanned || !b.population) continue
      p += b.population
      const mv = (365.2425 / 30) * w.usdPerCr
      r.academy =
        (r.academy ?? 0) +
        ((b.academy?.spent ?? 0) * mv * 100) / consumerIndex(b)
      const l = b.labor
      const home = (a[b.name] ??= [0, 0, 0, 0])
      home[0] += b.population
      home[1] += l?.unemployed ?? 0
      home[2] += l?.force ?? 0
      home[3] += b.accounts.real * w.usdPerCr
      for (const [i, [name, s]] of Object.entries(
        b.serviceMarket ?? {},
      ).entries()) {
        r[name] =
          (r[name] ?? 0) +
          (s.served - s.remoteIn + s.remoteOut) * mv * w.serviceBasePrices[i]
      }
    }
  }
  if (p)
    console.log(
      y,
      Object.entries(r)
        .map(([k, v]) => k + Math.round(v / p))
        .join(' '),
      Object.entries(a)
        .filter(([, v]) => v[0] / p > 0.02)
        .map(([k, v]) => [
          k,
          Math.round((100 * v[0]) / p),
          Math.round((100 * v[1]) / v[2]),
          Math.round(v[3] / v[0]),
        ]),
    )
}
