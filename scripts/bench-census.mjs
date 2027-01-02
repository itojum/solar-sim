// Read only. Record aggregate counts, never copy the world into the IPC payload.
export function census(world, start) {
  const countries = Object.values(world.factions).filter(f => !f.mergedInto)
  const bases = Object.values(world.bases)
  const ships = Object.values(world.ships)
  const habitats = Object.values(world.orbitalDepots ?? {}).flatMap(d => d.habitat ? [d.habitat] : [])
  const unions = world.unionLedger?.unions ?? []
  const total = rows => Object.values(rows ?? {}).reduce((a, n) => a + n, 0)
  const mismatch = (n, ledger) => Math.floor(n) !== (ledger?.total ?? 0) ||
    Math.floor(n) !== total(ledger?.people)
  const wars = world.wars ?? []
  const assignments = wars.flatMap(w => w.campaign?.orders.map(o => o.ship) ?? [w.shipId])
  return {
    day: world.day - start,
    countries: countries.length,
    inhabited: new Set(bases.filter(b => b.population >= 1).map(b => b.ownerId)).size,
    sites: bases.length,
    population: Math.floor(bases.reduce((n, b) => n + b.population, 0)),
    habitats: habitats.length,
    ships: ships.length,
    passengers: ships.reduce((n,s) => n + (s.passengers ?? 0), 0),
    hulls: countries.reduce((n,f) => n + (f.fleet?.hulls.length ?? 0), 0),
    wars: wars.length,
    participants: wars.reduce((n,w) => n + (w.campaign?.participants.length ?? 2), 0),
    duplicateOrders: assignments.length - new Set(assignments).size,
    unions: unions.length,
    levels: unions.map(u => u.level).sort(),
    clauses: unions.reduce((n,u) => n + u.clauses.length, 0),
    controls: world.armament?.controls.length ?? 0,
    counters: world.armament?.counters.length ?? 0,
    procurement: { ...world.armament?.constraints },
    derived: world.culturalEvolution?.nodes.length ?? 0,
    history: world.chronicle.length,
    cultureSamples: world.culturalEvolution?.nodes.reduce((n, c) => n + (c.history?.length ?? 0), 0) ?? 0,
    ...world.scenario === 'countries' && {
      siteErrors: bases.filter(b => mismatch(b.population, b.cultures)).length,
      orbitErrors: habitats.filter(h => mismatch(h.people, h.cultures)).length,
      shipErrors: ships.filter(s => (s.passengers ?? 0) !== total(s.passengerCultures)).length,
    },
  }
}
