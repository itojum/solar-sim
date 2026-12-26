// Snapshot of active household participations and surviving equipment.
// Run against both sets of simulate saves. All money is nominal Cr.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

for (const file of process.argv.slice(2)) {
  const { world: w } = JSON.parse(gunzipSync(readFileSync(file)))
  const cr = w.usdPerCr ?? 1
  const row = {
    file,
    seed: w.seed,
    day: w.day,
    domesticCr: 0,
    abroadCr: 0,
    fromEarthDomesticCr: 0,
    fromEarthForeignCr: 0,
    fromEarthCr: 0,
    toEarthCr: 0,
    unlocatedCr: 0,
  }
  for (const f of Object.values(w.factions)) {
    for (const loan of f.bank?.book ?? []) {
      if (!(loan.stake > 0)) continue
      const home = w.bases[loan.site],
        target = w.bases[loan.base]
      const value = loan.stake * cr
      if (!home || !target) {
        row.unlocatedCr += value
        continue
      }
      if (home.ownerId === target.ownerId) row.domesticCr += value
      else row.abroadCr += value
      if (home.bodyId === 'earth' && target.bodyId !== 'earth') {
        row.fromEarthCr += value
        if (home.ownerId === target.ownerId) row.fromEarthDomesticCr += value
        else row.fromEarthForeignCr += value
      }
      if (home.bodyId !== 'earth' && target.bodyId === 'earth')
        row.toEarthCr += value
    }
  }
  const equipment = (earth) => {
    let original = 0,
      remaining = 0,
      extensions = 0
    for (const b of Object.values(w.bases)) {
      if ((b.bodyId === 'earth') !== earth || b.status === 'abandoned') continue
      for (const x of Object.values(b.businesses ?? {})) {
        if (x.state === '閉鎖') continue
        original += x.originalBase ?? 0
        remaining += x.capitalBase ?? 0
        if (x.capital)
          extensions += Object.values(x.capital).reduce((a, b) => a + b, 0)
      }
    }
    return {
      retained: original ? remaining / original : null,
      extensionsCr: extensions * cr,
    }
  }
  console.log(
    JSON.stringify({ ...row, earth: equipment(true), space: equipment(false) }),
  )
}
