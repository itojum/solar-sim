// Compare simulate snapshots from each revision. Stocks and the last monthly
// flows are kept separate. The rate of pension funding is weighted by claims.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

for (const file of process.argv.slice(2)) {
  const { world: w } = JSON.parse(gunzipSync(readFileSync(file))).world
  const sites = Object.values(w.bases).filter(
    (b) => b.status !== 'abandoned' && !b.unmanned,
  )
  const cr = w.usdPerCr ?? 1
  let seats = 0,
    age = 0,
    vacant = 0,
    claim = 0,
    paid = 0,
    recovered = 0,
    earth = 0,
    space = 0
  for (const b of sites) {
    const v = b.vintage
    if (v?.housing.units) {
      seats += v.housing.units
      age += (v.housing.units * (v.day - v.housing.built)) / 365.2425
      vacant += Math.max(0, v.housing.units - b.population)
    }
    claim += b.demography?.pensionClaim ?? 0
    paid += (b.pension ?? 0) + (b.demography?.pensionSupport ?? 0)
    recovered += b.households?.recoveredMetal ?? 0
    if (b.bodyId === 'earth') earth += b.accounts?.real ?? 0
    else space += b.accounts?.real ?? 0
  }
  console.log(
    JSON.stringify({
      file,
      seed: w.seed,
      day: w.day,
      meanYears: seats ? age / seats : null,
      vacancy: seats ? vacant / seats : null,
      claimCr: claim * cr,
      paidCr: paid * cr,
      coverage: claim ? paid / claim : null,
      recovered,
      earthMined: w.extraction.earth[1] - 30 * 1.7e8,
      spaceShare: space / (space + earth),
    }),
  )
}
