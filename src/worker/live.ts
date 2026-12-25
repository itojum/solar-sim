import type { Save } from './types'

export type Cursor = {
  events: number
  samples: number
  last?: number
  reported?: number
  day: number
  seed: number
}
export function cursor(save: Save): Cursor {
  return {
    events: save.world.chronicle.length,
    samples: save.series.length,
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
  return {
    keep,
    save: {
      ...save,
      // Same accounting period, so reuse the aggregate already on the UI thread.
      average:
        from.reported != null && from.reported === save.world.accountsDay
          ? undefined
          : save.average,
      series: save.series.slice(samples),
      world: {
        ...save.world,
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
      chronicle: existing.world.chronicle
        .slice(0, keep.events)
        .concat(save.world.chronicle),
    },
  }
}
