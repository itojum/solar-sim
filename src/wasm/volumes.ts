import { chainOf, type realPrices } from '../sim/chain'
import { housingOutput } from '../sim/housing'
import { inputs } from '../sim/clientServices'
import { services, serviceOutput } from '../sim/services'
import type { Base, World } from '../sim/types'
import type { liveWorld } from './live'

export function volumes(
  live: ReturnType<typeof liveWorld>,
  w: World,
  prices: ReturnType<typeof realPrices>,
) {
  const c = chainOf(w)
  const rows = [
    ...prices.output,
    ...prices.input,
    ...prices.service,
    prices.research,
    prices.trade,
    prices.infrastructure,
    prices.housing,
  ]
  const batch: Base[] = []
  function flush() {
    if (!batch.length) return
    const out = live.run(33, rows, 184 + batch.length * 7)
    for (let i = 0; i < 92; i++) {
      c.volume[i] = out[i]
      c.value[i] = out[i + 92]
    }
    for (let j = 0; j < batch.length; j++) {
      const b = batch[j],
        a = b.accounts!,
        k = 184 + j * 7
      a.exports = out[k]
      a.imports = out[k + 1]
      a.household = out[k + 2]
      a.real = out[k + 3]
      a.gross = out[k + 4]
      a.intermediate = out[k + 5]
      a.gdp = out[k + 6]
      for (const aggregate of [
        w.factions[b.ownerId].accounts!,
        w.bodyAccounts![b.bodyId],
      ]) {
        aggregate.exports += a.exports
        aggregate.imports += a.imports
        aggregate.household! += a.household
        aggregate.real += a.real
        aggregate.gross += a.gross
        aggregate.intermediate += a.intermediate
        aggregate.gdp += a.gdp
      }
    }
    batch.length = 0
    rows.length = 92
  }
  function add(b: Base, index: number) {
    if (!batch.length) rows.push(...c.volume, ...c.value)
    batch.push(b)
    const p = b.plant!
    for (const column of [
      p.made,
      p.inputs,
      p.outputGrade,
      p.inputGrade,
      p.price,
    ]) {
      for (let i = 0; i < 40; i++) rows.push(column?.[i] ?? 1)
    }
    for (const name of services) {
      const m = b.serviceMarket?.[name],
        buyers = m?.clients
      rows.push(
        m?.served ?? 0,
        m?.remoteIn ?? 0,
        m?.remoteOut ?? 0,
        m?.quality ?? 1,
        buyers?.supplied ?? 0,
        buyers?.received ?? 0,
        m?.price ?? 0,
        m?.remoteIncome ?? 0,
        buyers?.sales ?? 0,
        buyers?.bought ?? 0,
        m?.exports ?? 0,
        m?.imports ?? 0,
      )
    }
    const o = b.businessOffice,
      x = b.infrastructure
    rows.push(
      index || 100,
      serviceOutput(b),
      b.academy?.spent ?? 0,
      housingOutput(b),
      b.housing?.units ?? 0,
      inputs(b),
      b.unmanned ? 1 : 0,
      p.household ?? 0,
      b.occupations?.inKind ?? 0,
      o?.sales ?? 0,
      o?.purchases ?? 0,
      o?.outputVolume ?? 0,
      o?.inputVolume ?? 0,
      o?.exports ?? 0,
      o?.imports ?? 0,
      x?.publicCost ?? 0,
      x?.privateCost ?? 0,
      x?.publicUnits ?? 0,
    )
    // 276 shared values, 314 per site. The next chunk starts at the
    // immediately preceding cumulative volumes to preserve summation order.
    if (batch.length === 12) flush()
  }
  return { add, flush }
}
