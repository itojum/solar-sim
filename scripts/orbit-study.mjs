// Run from the repository root with the Node version in .nvmrc.
// Build a separate entry so the experiment is never imported by the worker.
import { build } from 'vite'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const outDir = await mkdtemp(join(tmpdir(), 'solar-orbit-'))
await build({
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  build: {
    ssr: 'scripts/orbit-entry.ts',
    outDir,
    rollupOptions: { output: { entryFileNames: 'study.mjs' } },
  },
})
const sim = await import(pathToFileURL(join(outDir, 'study.mjs')).href)
const modes = ['control', 'depot', 'habitat', 'investment', 'access']
for (const seed of [2026, 0]) {
  const initial = sim.createWorld(seed)
  for (let day = 0; day < 30; day++) sim.step(initial)
  const port = initial.bases.b0
  const owner = initial.factions[port.ownerId]
  // Hold technology constant across all five arms. No free cash or stores.
  Object.assign(owner.tech, { life: 4, shipbuilding: 4, energy: 3 })
  for (const mode of modes) {
    const w = structuredClone(initial)
    const p = w.bases[port.id],
      f = w.factions[p.ownerId]
    let bill = 0,
      freight = 0,
      fuel = 0,
      lead = 0,
      peak = 0,
      closingMs = 0,
      shares = 0,
      firstLease = null
    function order(fn, goods) {
      const before = f.budget.reserves,
        stock = p.stock.fuel
      const ok = fn()
      if (ok) {
        const paid = before - f.budget.reserves
        bill += paid
        const stores = sim.resources.reduce(
          (sum, r, i) =>
            sum + goods[r] * (p.plant.salePrice?.[i] || p.plant.price[i]),
          0,
        )
        freight += paid - stores
        fuel += stock - p.stock.fuel
        lead += w.orbitalDepots[p.id].flight.arrival - w.day
      }
      return ok
    }
    const d =
      mode === 'control'
        ? undefined
        : order(() => sim.buildOrbitalDepot(w, p), {
            water: 0,
            metal: 102,
            energy: 4,
            food: 0,
            fuel: 0,
          })
    const start = performance.now()
    for (let day = 1; day <= 122; day++) {
      const t = performance.now()
      sim.step(w)
      if (w.day === w.accountsDay)
        closingMs = Math.max(closingMs, performance.now() - t)
      if (!d) continue
      if (day === 1) {
        const cargo = { water: 6, food: 3, metal: 32, energy: 10, fuel: 0 }
        order(() => sim.dispatchDepotShuttle(w, p, 'up', cargo), cargo)
      }
      if (day === 2) {
        if (mode === 'habitat')
          sim.staffOrbit(w, p, { jobs: 10, wage: 0.35, rent: 0.05 })
        if (mode === 'access') shares = sim.syndicateOrbit(w, d, 40)
        if (mode === 'investment' || mode === 'access')
          sim.startInvestment(w, p)
      }
      if (d.investment?.receipts && firstLease === null) firstLease = day
      peak = Math.max(peak, d.habitat?.people ?? 0)
      assert.ok(
        Object.values(d.stock).every((n) => n >= 0 && Number.isFinite(n)),
      )
    }
    const ms = performance.now() - start
    if (mode === 'control') assert.equal(w.orbitalDepots, undefined)
    const h = d?.habitat,
      a = d?.investment
    const cr = (x) => Math.round((x ?? 0) * w.usdPerCr)
    console.log(
      JSON.stringify({
        seed,
        mode,
        use: d ? sim.orbitUse(d) : null,
        lead,
        fuel,
        billCr: cr(bill),
        freightCr: cr(freight),
        shares,
        peak,
        people: h?.people ?? 0,
        evacuated: h?.evacuated ?? 0,
        arrearsCr: cr(h?.arrears),
        firstLease,
        receiptsCr: cr(a?.receipts),
        netRentCr: cr(a?.margin),
        stock: d?.stock,
        depotBytes: d ? Buffer.byteLength(JSON.stringify(d)) : 0,
        bytes: Buffer.byteLength(JSON.stringify(w)),
        heap: process.memoryUsage().heapUsed,
        ms,
        closingMs,
      }),
    )
  }
}
