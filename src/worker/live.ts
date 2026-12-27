import { calendarYear } from '../sim/movementHistory'
import { baseIndex, regionKey } from '../sim/baseIndex'
import type { World } from '../sim/types'
import type { Save } from './types'

export type Cursor = {
  events: number
  samples: number
  last?: number
  reported?: number
  regionDetail?: string
  day: number
  seed: number
}
export function cursor(save: Save): Cursor {
  return {
    events: save.world.chronicle.length,
    samples: save.series.length,
    regionDetail: save.regionDetail,
    reported: save.average ? save.world.accountsDay : undefined,
    last: save.series.at(-1)?.day,
    day: save.world.day,
    seed: save.world.seed,
  }
}
// History grows by appending. At New Year, thinning can invalidate the
// sample prefix, in which case send the compacted series in full.
export function incremental(save: Save, from?: Cursor) {
  if (
    !from ||
    from.seed !== save.world.seed ||
    from.day > save.world.day ||
    from.events > save.world.chronicle.length
  )
    return { save }
  const samples =
    from.samples && save.series[from.samples - 1]?.day === from.last
      ? from.samples - 1
      : 0
  const keep = { samples, events: from.events }
  const h = save.world.movementHistory
  const first = calendarYear(from.day)
  const years: NonNullable<World['movementHistory']>['years'] = {}
  if (h)
    for (let y = first; y <= calendarYear(save.world.day); y++) {
      if (h.years[y]) years[y] = h.years[y]
    }
  return {
    keep,
    save: {
      ...save,
      // Same accounting period, so reuse the aggregate already on the UI thread.
      average:
        from.reported != null &&
        from.reported === save.world.accountsDay &&
        from.regionDetail === save.regionDetail
          ? undefined
          : save.average,
      series: save.series.slice(samples),
      world: {
        ...save.world,
        movementHistory: h && { ...h, years },
        chronicle: save.world.chronicle.slice(from.events),
      },
    },
  }
}
export function appendSnapshot(
  existing: Save | undefined,
  save: Save,
  keep?: Pick<Cursor, 'samples' | 'events'>,
) {
  if (!keep) return save
  if (
    !existing ||
    existing.world.seed !== save.world.seed ||
    existing.world.day > save.world.day
  )
    return existing
  return {
    ...save,
    average:
      save.average ??
      (save.world.accountsDay === existing.world.accountsDay
        ? existing.average
        : undefined),
    series: existing.series.slice(0, keep.samples).concat(save.series),
    world: {
      ...save.world,
      movementHistory: save.world.movementHistory && {
        ...save.world.movementHistory,
        years: {
          ...existing.world.movementHistory?.years,
          ...save.world.movementHistory.years,
        },
      },
      chronicle: existing.world.chronicle
        .slice(0, keep.events)
        .concat(save.world.chronicle),
    },
  }
}

// The national page falls back to the first active holding of a country.
export function currentRegion(
  w: World,
  nation: string,
  initial: string,
  body: string,
) {
  const owner =
    w.factions[nation]?.id ??
    w.factions[initial]?.id ??
    Object.keys(w.factions)[0]
  const sites = baseIndex(w)
    .byOwner.get(owner)
    ?.filter((b) => b.status !== 'abandoned')
  if (sites?.length)
    return regionKey(
      owner,
      sites.some((b) => b.bodyId === body) ? body : sites[0].bodyId,
    )
}

// Project only the newly shipped part of an analysis response. Historical
// samples contain small regional totals. Item-level records stay in the worker
// unless this specific market is open.
function marketProjection(save: Save): Save {
  const { world: w, regionDetail: key } = save
  const sites = key ? baseIndex(w).byRegion.get(key) : undefined
  const owner = sites?.[0]?.ownerId
  const ids = new Set(
    sites?.filter((b) => b.status !== 'abandoned').map((b) => b.id),
  )
  const policy = owner && w.regionalPolicy?.byOwner[owner]
  const bySite = <T>(book: Record<string, T>) =>
    Object.fromEntries(
      [...ids].filter((id) => book[id]).map((id) => [id, book[id]]),
    )
  const report = save.average
  const average = report && {
    count: report.count,
    mean: Object.fromEntries(
      Object.entries(report.mean).filter(
        ([k]) =>
          !k.startsWith('region:') &&
          (!k.startsWith('ground:') ||
            (key && k.startsWith('ground:' + key + ':'))),
      ),
    ),
  }
  return {
    ...save,
    average,
    world: {
      ...w,
      ground: sites &&
        w.ground && {
          day: w.ground.day,
          flows: bySite(w.ground.flows),
          transit: w.ground.transit.filter(
            (load) => ids.has(load.to) && load.buyer === owner,
          ),
        },
      resale: sites && w.resale && bySite(w.resale),
      regionalPolicy:
        owner && policy && w.regionalPolicy
          ? { ...w.regionalPolicy, byOwner: { [owner]: policy } }
          : undefined,
    },
  }
}

export function analysisPacket(save: Save, from?: Cursor) {
  const packet = incremental(save, from)
  return { ...packet, save: marketProjection(packet.save) }
}
