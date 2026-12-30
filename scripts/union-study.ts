// Offline snapshot analysis only. See docs/history/space-unions.md for the sample.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { relationKey, START_DAY, YEAR } from '../src/sim/core'
import { dependency } from '../src/sim/sovereignty'
import type { World, Faction } from '../src/sim/types'

function study(w: World) {
  const sites = Object.values(w.bases).filter((b) => b.status !== 'abandoned')
  const homes = (f: Faction) =>
    sites.filter((b) => b.ownerId === f.id && b.population >= 1)
  const real = (f: Faction) => f.accounts?.real ?? 0
  const countries = Object.values(w.factions)
    .filter((f) => !f.mergedInto && homes(f).length)
    .sort((a, b) => real(b) - real(a))
  const space = countries.filter((f) => {
    const capital = w.bases[f.capitalId]
    return capital && capital.bodyId !== 'earth'
  })
  const subjects = space
    .filter((f) => f.overlordId)
    .map((f) => {
      const parent = w.factions[f.overlordId!]
      const s = dependency(w, f.id, parent.id)
      return {
        key: relationKey(f.id, parent.id),
        local: space.includes(parent),
        allowed: !s.mergeReason,
        economic: s.economic,
        affinity: s.affinity,
        acceptance: s.acceptance,
        autonomy: f.values.autonomy,
      }
    })
  const allowed = subjects.filter((s) => s.allowed)
  const strong = allowed.filter((s) => s.economic >= 65)
  const similar = strong.filter((s) => s.affinity >= 75)
  const willing = similar.filter((s) => s.acceptance >= 75)
  const free = space.filter((f) => !f.overlordId)
  const eligible = free.filter(
    (f) =>
      !Object.values(w.factions).some(
        (c) => !c.mergedInto && c.overlordId === f.id,
      ),
  )
  const offers = eligible.map((a) =>
    free
      .filter(
        (b) =>
          a !== b && (b.accounts?.gdp ?? 0) >= 1.4 * (a.accounts?.gdp ?? 0),
      )
      .map((b) => dependency(w, a.id, b.id)),
  )
  const count = (test: (s: ReturnType<typeof dependency>) => boolean) =>
    offers.filter((scores) => scores.some(test)).length
  const pairs = []
  const peace = (f: Faction) =>
    !w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
  for (const [i, a] of free.entries()) {
    if (!peace(a)) continue
    for (const b of free.slice(i + 1)) {
      if (!peace(b)) continue
      const ab = dependency(w, a.id, b.id)
      const ba = dependency(w, b.id, a.id)
      if (!ab.share || !ba.share) continue
      pairs.push({
        key: relationKey(a.id, b.id),
        level: w.treaties?.[relationKey(a.id, b.id)]?.level ?? 0,
        share: Math.min(ab.share, ba.share),
        exposure: Math.min(ab.exposure, ba.exposure),
        trust: ab.trust,
        affinity: ab.affinity,
        ratio: (real(a) + real(b)) / real(countries[0]),
      })
    }
  }
  const aligned = pairs.filter((p) => p.trust >= 65 && p.affinity >= 75)
  const candidates = aligned.filter((p) => p.share >= 10 && p.exposure >= 1)
  const output = (earth: boolean) =>
    sites.reduce(
      (n, b) =>
        n + ((b.bodyId === 'earth') === earth ? (b.accounts?.real ?? 0) : 0),
      0,
    )
  const leader = countries[0]
  if (!leader) throw new Error('No populated nation')
  return {
    seed: w.seed,
    year: Math.round((w.day - START_DAY) / YEAR),
    spaceShare: output(false) / (output(true) + output(false)),
    leader: leader.name,
    capital: w.bases[leader.capitalId]?.bodyId,
    spaceLeader: space[0]?.name,
    largestRatio: space.length ? real(space[0]) / real(leader) : 0,
    combinedRatio: space.reduce((n, f) => n + real(f), 0) / real(leader),
    nations: space.length,
    single: space.filter((f) => homes(f).length === 1).length,
    subjects: subjects.length,
    eligible: eligible.length,
    larger: offers.filter((list) => list.length).length,
    dependent: count((s) => s.economic >= 40),
    request: count((s) => s.canRequest),
    accepted: count((s) => !s.reason),
    mergers: w.chronicle.filter(
      (e) => e.kind === 'diplomacy' && e.text.includes('を合併し'),
    ).length,
    spaceOverlord: subjects.filter((s) => s.local).length,
    allowed: allowed.length,
    strong: strong.length,
    similar: similar.length,
    willing,
    autonomousBlock: subjects.filter((s) => s.autonomy >= 35).length,
    automatic: willing.filter((s) => s.autonomy < 35).length,
    trading: pairs.length,
    aligned: aligned.length,
    mutual: aligned.filter((p) => p.share >= 10).length,
    customs: aligned.filter((p) => p.level === 3).length,
    candidates,
  }
}
for (const file of process.argv.slice(2)) {
  const { world } = JSON.parse(gunzipSync(readFileSync(file)))
  console.log(JSON.stringify(study(world)))
}
