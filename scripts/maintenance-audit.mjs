// Read-only, one snapshot at a time. Run with chronologically ordered saves.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
for (const file of process.argv.slice(2)) {
  const { world: w } = JSON.parse(gunzipSync(readFileSync(file)))
  const totals = {
    cities: 0,
    damaged: 0,
    ruined: 0,
    unpaid: 0,
    materialShort: 0,
    empty: {},
  }
  for (const b of Object.values(w.bases)) {
    if (b.kind !== 'city' || b.population < 1) continue
    totals.cities++
    if (b.damage > 0) totals.damaged++
    if (b.damage >= 1) totals.ruined++
    if (b.repairs?.used < b.repairs?.due) totals.materialShort++
    if (b.maintenancePaid < 1) {
      totals.unpaid++
      for (const [r, due] of Object.entries(b.maintenance ?? {}))
        if (due > 0 && b.stock[r] < 1e-8)
          totals.empty[r] = (totals.empty[r] ?? 0) + 1
    }
  }
  console.log(JSON.stringify({ file, day: w.day, ...totals }))
}
