import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import type { Save } from '../src/worker/types'
import { stock, type Port } from '../src/sim/portQuotes'
export function audit(save: Save, days: number, buyer: string, seller: string) {
  const w = save.world
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  const months = []
  for (let day = 1; day <= days; day++) {
    step(w)
    const row = w.factions[buyer]?.tradeWindow?.at(-1)
    if (row?.day !== w.day) continue
    const sites = Object.values(w.bases).filter(
      (b): b is Port =>
        b.ownerId === buyer && !!b.plant && b.status !== 'abandoned',
    )
    months.push({
      day: w.day,
      items: row.incoming.map((quantity, i) => {
        let inventory = 0,
          shortage = 0,
          halted = 0
        for (const b of sites) {
          const held = stock(b, i)
          inventory += held
          shortage += Math.max(0, b.plant.target[i] - held)
          if (b.plant.halted?.[i]) halted++
        }
        const volume = row.volumes?.[seller]?.[i] ?? 0
        return {
          i,
          quantity,
          volume,
          share: quantity ? volume / quantity : null,
          importUse: row.used[i] ? volume / row.used[i] : null,
          spent: Object.values(row.suppliers ?? {}).reduce(
            (n, x) => n + (x[i] ?? 0),
            0,
          ),
          paid: row.suppliers?.[seller]?.[i] ?? 0,
          used: row.used[i],
          made: row.made[i],
          inventory,
          shortage,
          halted,
        }
      }),
    })
  }
  return months
}
