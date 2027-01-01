import type { liveWorld } from '../wasm/live'
import { buildPayment } from './buildPayment'
import { record } from './core'
import {
  factoryItems,
  factorySlots,
  firstFactory,
  kiln,
  landUsed,
  plantSize,
} from './factories'
import { writeProjectOrders } from './industrialPolicyWasm'
import { commission } from './investment'
import { material } from './materialId'
import type { Base, Faction, FactoryProject, World } from './types'

const cursor = 12,
  site = 14,
  bid = 15,
  job = 8
const start = cursor + site

// An opening changes the investors available for the very next purchase.
// Keep the shared bank, subscription and commissioning transactions in order.
export function factoryBuild(
  live: ReturnType<typeof liveWorld>,
  w: World,
  b: Base,
  f: Faction,
  projects: FactoryProject[],
) {
  const p = b.plant
  if (!projects.length || !p) return
  const original = projects.slice(),
    n = original.length,
    l = b.labor
  const end = start + 1 + bid * n
  const opening = live.ledger(251, end + 2 * n, (rows) => {
    rows.set([
      0,
      b.kit ?? 0,
      p.stock[material],
      landUsed(b),
      factorySlots(b, f),
      +(b.status !== 'stable'),
      +!!b.factories?.includes(kiln),
      0,
      0,
      0,
      0,
      0,
      +(b.status === 'abandoned'),
      +!!b.blockade,
      b.maintenancePaid ?? 1,
      b.damage,
      b.unrest,
      +(b.status === 'declining'),
      +!!b.unmanned,
      +(b.kind === 'colony'),
      l?.force ?? 0,
      l?.unemployment ?? 0,
      l?.staffingGapRate ?? 0,
      l?.reference ?? 0.15,
      b.externalCapital ?? 0,
      b.infrastructure?.coverage ?? 1,
    ])
    writeProjectOrders(rows.subarray(start, end), b, f, original)
    for (let i = 0; i < n; i++) {
      const name = original[i].name
      rows[end + 2 * i] =
        (factoryItems(name)[0] ?? 0) < firstFactory ? 0 : plantSize(name)
      rows[end + 2 * i + 1] = +(name === kiln)
    }
  })
  if (opening[7] < 0) return
  // Purchasing and commissioning can both reuse or grow the Wasm memory.
  // Keep only the compact jobs and cursor in independent host memory.
  const queue = new Float64Array(n * job)
  for (let i = 0; i < n; i++) {
    const k = start + 1 + bid * i
    queue.set(opening.subarray(k, k + job), i * job)
  }
  const state = new Float64Array(cursor + job)
  state.set(opening.subarray(0, cursor))
  state[0] = 1
  while (state[7] >= 0) {
    const k = state[7] * job
    state.set(queue.subarray(k, k + job), cursor)
    const project = original[state[cursor]]
    const { name } = project
    buildPayment(live, w, b, f, { factory: name }, state[cursor + 2], {
      kind: 251,
      state,
    })
    project.progress = state[10]
    if (!state[11]) continue
    b.factories!.push(name)
    commission(w, b, f, project)
    projects.splice(projects.indexOf(project), 1)
    record(
      w,
      'development',
      b.name +
        'で' +
        name +
        (project.standing ? 'が再開' : 'が完成') +
        (project.investor ? '（' + project.investor + 'が出資）' : ''),
      [f.id, b.id],
      b.bodyId,
    )
  }
}
