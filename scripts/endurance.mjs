// Run against a standalone build of src/sim/index.ts. See docs/plans/technology-roadmap.md.
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const { createWorld, step } = await import(pathToFileURL(process.argv[2]).href);
const seed = Number(process.argv[3] ?? 2026);
const days = Number(process.argv[4] ?? 356000);
assert(Number.isSafeInteger(seed) && Number.isSafeInteger(days) && days > 0);
const w = createWorld(seed);
const start = Date.UTC(2026, 0, 1);
const target = (Date.UTC(2591, 4, 16) - start) / 86400000;
let activeMonths = 0,
  months = 0,
  peakShips = 0;
for (let d = 1; d <= days; d++) {
  step(w);
  if (d % 30 === 0) {
    const ships = Object.keys(w.ships).length;
    months++;
    if (ships) activeMonths++;
    peakShips = Math.max(peakShips, ships);
    for (const b of Object.values(w.bases)) {
      assert(
        Object.values(b.stock).every((n) => Number.isFinite(n) && n >= 0),
        "stock " + b.id + " day " + d,
      );
    }
  }
  if (d % 36524 !== 0 && d !== target && d !== days) continue;
  const bases = Object.values(w.bases);
  const countries = Object.values(w.factions).filter((f) => !f.mergedInto);
  for (const b of bases)
    assert(
      Number.isFinite(b.population) && b.population >= 0 && b.population < 5e9,
      "population " + b.id + " day " + d,
    );
  console.log(
    JSON.stringify({
      seed,
      date: new Date(start + d * 86400000).toISOString().slice(0, 10),
      population: Math.round(bases.reduce((a, x) => a + x.population, 0)),
      largestBase: Math.max(...bases.map((b) => b.population)),
      bases: bases.length,
      stable: bases.filter((x) => x.status === "stable").length,
      countries: countries.length,
      ships: Object.keys(w.ships).length,
      activeMonths,
      months,
      peakShips,
      depotCalls: bases.reduce((a, x) => a + (x.depot?.calls ?? 0), 0),
      discoveries: countries.map((x) =>
        Object.values(x.knowledge.count).reduce((a, v) => a + v, 0),
      ),
    }),
  );
  activeMonths = months = 0;
}
