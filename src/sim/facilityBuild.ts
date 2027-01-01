import type { liveWorld } from '../wasm/live'
import { buildPayment } from './buildPayment'
import type { Client } from './building'
import { record } from './core'
import { kiln } from './factories'
import { invalidateWorkplaces } from './workplaces'
import type { Base, Faction, World } from './types'

const slots = ['homesite', 'slipway', 'construction'] as const
const header = 14,
  width = 17

// Orders are quoted together. Purchase and completion must remain in slot
// order because each completion can change the next buyer's collateral.
export function facilityBuild(
  live: ReturnType<typeof liveWorld>,
  w: World,
  b: Base,
  f: Faction,
) {
  if (!b.homesite && !b.slipway && !b.construction) return
  const labor = b.labor
  const rows = [
    0,
    Number(!!b.blockade),
    b.damage,
    b.unrest,
    Number(b.status === 'declining' || b.status === 'evacuating'),
    b.maintenancePaid ?? 1,
    b.kit ?? 0,
    Number(!!b.factoryProjects?.some((project) => project.name === kiln)),
    labor?.force ?? 0,
    labor?.unemployment ?? 0,
    labor?.staffingGapRate ?? 0,
    labor?.reference ?? 0.15,
    b.externalCapital ?? 0,
    b.infrastructure?.coverage ?? 1,
  ]
  for (const slot of slots) {
    const project: (Base['construction'] & { standing?: number }) | undefined =
      b[slot]
    if (!project) continue
    const c = project.cost
    rows.push(
      project.target,
      project.months,
      project.spentMonths,
      project.units ?? NaN,
      c.water,
      c.metal,
      c.energy,
      c.food,
      c.fuel,
      project.standing ?? 0,
      project.capacityAdded,
      project.industryAdded ?? 0,
      project.slips ?? 0,
      Number(slot === 'slipway'),
      0,
      0,
      0,
    )
  }
  // Purchases can reuse the ledger or grow the underlying Wasm memory.
  const quotes = live.ledger(250, rows.length, (d) => d.set(rows)).slice(header)
  let i = 0
  for (const slot of slots) {
    const project = b[slot]
    if (!project) continue
    const q = quotes.subarray(i, i + width)
    i += width
    if (!q[16]) continue
    const { target, name, cost, capacityAdded } = project
    const client: Client =
      q[16] === 1
        ? { homes: true }
        : q[16] === 2
          ? { district: true }
          : {
              utility:
                slot === 'slipway'
                  ? '造船所'
                  : (b.facilities[target]?.type ?? name),
            }
    const out = new Float64Array(header + width)
    out.set([
      1,
      0,
      b.industry ?? NaN,
      Number(!!b.unmanned),
      b.population,
      b.industryProjects ?? 0,
      b.capacity,
      b.housingProjects ?? 0,
      b.habitat?.level ?? 0,
      b.facilities[5]?.level ?? 0,
      b.facilities[target]?.level ?? 0,
      b.salvageable?.[target] ?? 0,
      0,
      0,
    ])
    out.set(q, header)
    if (slot === 'slipway' && !b.facilities[5]?.level)
      out.set(live.ledger(250, out.length, (d) => d.set(out)))
    else buildPayment(live, w, b, f, client, q[15], { kind: 250, state: out })
    const action = out[header + 16]
    if (action === -1) {
      b.slipway = undefined
      continue
    }
    project.spentMonths = out[header + 2]
    if (!action) continue
    b[slot] = undefined
    b.lastInvestment = {
      day: w.day,
      name,
      cost,
      units: q[3],
      capacityAdded,
      industryAdded: project.industryAdded,
    }
    switch (action) {
      case 1:
        b.industry = out[2]
        b.industryProjects = out[5]
        break
      case 2:
        b.capacity = out[6]
        b.housingProjects = out[7]
        break
      case 3:
        b.habitat!.level = out[8]
        continue
      case 4:
        b.facilities[5].level = out[9]
        continue
      case 5: {
        const scrap = (b.salvageable ??= [])
        scrap[target] = out[11]
        b.facilities[target].level = out[10]
        continue
      }
      case 6:
        b.facilities[5] = { type: name, level: out[10] }
        if (b.businesses) {
          invalidateWorkplaces(b.businesses)
          delete b.businesses.造船所
        }
        b.yardActivity = undefined
        break
      case 7:
        b.facilities.push({ type: name, level: out[10] })
        break
    }
    record(
      w,
      'development',
      b.name +
        'で' +
        name +
        (capacityAdded
          ? 'が完了（収容力 +' + capacityAdded + '人）'
          : 'が稼働を開始'),
      [f.id, b.id],
      b.bodyId,
    )
  }
}
