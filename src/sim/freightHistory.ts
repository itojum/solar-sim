import type { Ship, World } from './types'
import {
  completedUsage,
  loadRatio,
  type Freighter,
  type Usage,
} from './freighter'

export type FreightLeg = {
  relay?: string
  id: string
  name: string
  owner: string
  day: number
  from: string
  to: string
  kind: Freighter['leg']
  className: string
  utilization: number
  arrived: boolean
  dv: number
  profit?: number
  item?: number
  received?: number
  sharedCr?: number
  seller?: string
  hullId?: string
  voyage?: number
  usage?: Usage
}

// A bounded operating log, kept out of high-frequency frames. Commercial
// margins refer to the actual settled invoice, never to expected sales.
export function finishLeg(w: World, s: Ship, arrived: boolean) {
  const r = s.route,
    h = s.freighter
  if (!r || !h) return
  const tail = w.unposted?.at(-1)
  const sale =
    s.trade &&
    h.leg !== 'empty' &&
    tail?.day === w.day &&
    tail.from === s.originId &&
    tail.to === s.targetId
      ? tail
      : undefined
  const history = (w.freightHistory ??= [])
  history.push({
    ...(s.purpose?.includes('積み替え') ? { relay: s.purpose } : {}),
    id: s.id,
    name: s.name,
    owner: s.ownerId,
    day: w.day,
    from: r.from,
    to: r.to,
    kind: h.leg,
    className: h.className,
    utilization: loadRatio(h, h),
    arrived,
    dv: r.dv,
    profit: sale?.profit,
    item: sale?.item,
    received: sale?.quantity,
    sharedCr: sale?.haulage?.amount,
    seller: sale?.seller,
    hullId: h.hullId,
    voyage: h.voyage,
    usage: arrived ? completedUsage(h, r) : undefined,
  })
  if (history.length > 200) history.splice(0, history.length - 200)
}
