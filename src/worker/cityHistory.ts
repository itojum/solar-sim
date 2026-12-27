import { movements } from '../sim/movementHistory'
import type { HistoryEvent, World } from '../sim/types'

function subject({ kind, text }: HistoryEvent) {
  switch (kind) {
    case 'colony':
      return text.includes('再入植') ? '再入植' : '建設'
    case 'crisis':
      if (text.includes('放棄された')) return '放棄'
      if (text.includes('避難を要請')) return '避難要請'
      return '危機'
    case 'migration':
      if (text.includes('避難船に乗船')) return '避難出発'
      if (text.includes('人が避難')) return '避難到着'
      break
    case 'blockade':
      return '封鎖'
    case 'capture':
      return '占領'
    case 'independence':
      return '独立'
    case 'development':
      if (/自治交渉|独立運動|独立要求|独立目前/.test(text)) return '自治'
      if (/復旧が始まった|生活基盤が安定/.test(text)) return '復旧'
      break
    case 'intervention':
      if (text.includes('再入植と復旧が開始')) return '再入植'
      if (/事故|疫病/.test(text)) return '危機'
  }
}

type Entry = {
  event: HistoryEvent
  subject: NonNullable<ReturnType<typeof subject>>
}

// Keep references to the original journal. A name may have changed or been
// reused. Only an explicit base ID can establish membership in an episode.
export function cityIndex(w: World) {
  const byBase = new Map<string, Entry[]>()
  const unknown: Entry[] = []
  for (const event of w.chronicle) {
    const label = subject(event)
    if (!label) continue
    const row: Entry = { event, subject: label }
    let identified = false
    for (const id of event.actors) {
      if (!Object.hasOwn(w.bases, id)) continue
      let list = byBase.get(id)
      if (!list) byBase.set(id, (list = []))
      list.push(row)
      identified = true
    }
    if (
      !identified &&
      !event.actors.some((id) => id in w.ships || /^s\d+$/.test(id))
    )
      unknown.push(row)
  }
  // A passenger appears in one manifest, even when both events were recorded.
  const departures = new Map<string, number>()
  for (const m of movements(w, 1)) {
    if (m.mode === '避難' && m.year > 0)
      departures.set(m.from, (departures.get(m.from) ?? 0) + m.people)
  }
  return (id: string) => {
    const b = w.bases[id]
    const uncertain = unknown.filter(
      ({ event }) =>
        (!event.bodyId || event.bodyId === b.bodyId) &&
        event.text.includes(b.name),
    )
    const periods: {
      label: string
      start: number
      end?: number
      rows: Entry[]
    }[] = []
    let current: (typeof periods)[number] | undefined
    let openings = 0
    for (const row of byBase.get(id) ?? []) {
      const opens = row.subject === '建設' || row.subject === '再入植'
      if (opens) openings++
      if (opens || !current) {
        current = {
          label: opens ? '入植 ' + openings : '期間不明',
          start: row.event.day,
          rows: [],
        }
        periods.push(current)
      }
      current.rows.push(row)
      if (row.subject === '放棄') {
        current.end = row.event.day
        current = undefined
      }
    }
    return {
      periods,
      openings,
      uncertain,
      evacuated: w.movementHistory ? (departures.get(id) ?? 0) : undefined,
    }
  }
}
