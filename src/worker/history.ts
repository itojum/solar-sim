import type { HistoryEvent as Event } from '../sim/types'

// This projection serves both the bounded live feed and the full saved journal.
// Old records do not necessarily have byPlayer set on an intervention.
export const intervention = (e: Event) =>
  e.byPlayer || e.kind === 'intervention'
export const topics = {
  conflict: ['戦争', '#ff9276'],
  sovereignty: ['主権', '#f7cc74'],
  settlement: ['開拓', '#65e3be'],
  economic: ['経済', '#cfabff'],
  treaty: ['協定', '#86acff'],
  intervention: ['介入', '#5bd9ff'],
} as const
export type Topic = keyof typeof topics

export function turningPoint(
  e: Event,
): Exclude<Topic, 'intervention'> | undefined {
  switch (e.kind) {
    case 'war':
    case 'blockade':
    case 'capture':
    case 'peace':
      return 'conflict'
    case 'independence':
      return 'sovereignty'
    case 'colony':
      return 'settlement'
    case 'development':
      if (/独立運動|自治交渉/.test(e.text)) return 'sovereignty'
      break
    case 'crisis':
      if (/開拓.*失敗|放棄された|再入植/.test(e.text)) return 'settlement'
      if (/経済警戒|債務を再編|国債の引受不足|財政危機/.test(e.text))
        return 'economic'
      break
    case 'diplomacy':
    case 'intervention':
      if (e.text.includes('再入植')) return 'settlement'
      if (e.text.includes('政変')) return 'sovereignty'
      if (/属国となった|主権を回復|合併し|属国化(?!の要請)/.test(e.text))
        return 'sovereignty'
      if (/貿易協定|関税同盟/.test(e.text) && /離脱|締結|再交渉/.test(e.text))
        return 'treaty'
  }
}

export function matchesKind(e: Event, kind: string) {
  if (!kind) return true
  if (kind === 'intervention') return intervention(e)
  if (kind === 'important') return !!turningPoint(e)
  if (kind === 'crisis')
    return e.kind === 'crisis' || /事故|疫病|遭難/.test(e.text)
  if (kind in topics) return turningPoint(e) === kind
  return e.kind === kind
}

// Keep recent records plus independent filter tails. A flood of launches must
// never push every older intervention or war out of the corresponding tab.
export function liveTail(entries: Event[]) {
  const selected: Event[] = []
  let important = 0,
    crisis = 0,
    manual = 0,
    major = 0
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    let keep = i >= entries.length - 200
    if (manual < 100 && intervention(e)) {
      keep = true
      manual++
    }
    if (important < 120 || major < 32) {
      const topic = turningPoint(e)
      if (topic && important < 120) {
        keep = true
        important++
      }
      if (
        topic &&
        topic !== 'economic' &&
        topic !== 'treaty' &&
        e.kind !== 'development' &&
        major < 32
      ) {
        keep = true
        major++
      }
    }
    if (crisis < 80 && matchesKind(e, 'crisis')) {
      keep = true
      crisis++
    }
    if (keep) selected.push(e)
    if (
      !keep &&
      manual >= 100 &&
      important >= 120 &&
      crisis >= 80 &&
      major >= 32
    )
      break
  }
  return selected.reverse()
}

const passengers = /([\d,]+)人/
const count = (n: number) =>
  n >= 1e8
    ? Number((n / 1e8).toFixed(2)) + '億'
    : n >= 1e4
      ? Number((n / 1e4).toFixed(2)).toLocaleString('ja-JP') + '万'
      : n.toLocaleString('ja-JP')
export const eventText = (text: string) =>
  text.replace(
    /(?<![\d.,])([\d,]+)人/g,
    (_, n: string) => count(Number(n.replaceAll(',', ''))) + '人',
  )

export function routineOperation(e: Event) {
  const label = routine(e)
  return (
    label === '施設の閉鎖' || label === '施設の再開' || label === '船舶の回航'
  )
}

function routine(e: Event) {
  if (intervention(e)) return
  const t = e.text
  switch (e.kind) {
    case 'launch':
      if (t.includes('再入植')) return '再入植計画'
      if (t.includes('開拓')) return '開拓計画'
      return t.includes('回航') ? '船舶の回航' : '出航'
    case 'migration':
      return t.includes('避難') ? '避難' : '移住'
    case 'travel':
      return t.includes('観光客')
        ? '観光客の訪問'
        : t.includes('帰還')
          ? '帰還'
          : '旅行'
    case 'diplomacy':
      if (t.includes('緊急関税'))
        return t.includes('満了') ? '緊急関税の満了' : '緊急関税の発動'
      if (t.includes('通商方針')) return '通商方針の変更'
      if (turningPoint(e) === 'treaty')
        return t.includes('離脱')
          ? '協定離脱'
          : t.includes('再交渉')
            ? '協定の再交渉'
            : '協定締結'
      break
    case 'crisis':
      if (t.includes('遭難')) return '航路での遭難'
      if (t.includes('経済警戒')) return '経済警戒'
      if (t.includes('国債の引受不足')) return '国債の引受不足'
      if (t.includes('機能が低下')) return '拠点の機能低下'
      break
    case 'development':
      if (t.endsWith('が追加出資')) return '追加出資'
      if (t.includes('収容力')) return '収容力の増加'
      if (t.includes('閉鎖')) return '施設の閉鎖'
      if (t.includes('が再開')) return '施設の再開'
      if (t.includes('稼働を開始')) return '施設の稼働開始'
      if (t.includes('増設')) return '施設の増設'
      if (t.includes('帰投')) return '帰投'
      break
  }
}
export type Batch = { title: string; entries: Event[]; people: number }
export function groupEvents(entries: Event[], compact: boolean) {
  const batches: Batch[] = [],
    keyMap = new Map<string, Batch>()
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i],
      label = compact ? routine(e) : undefined
    if (!label) {
      batches.push({ title: '', entries: [e], people: 0 })
      continue
    }
    const date = new Date(946728000000 + 86400000 * e.day)
    const title =
      label === '追加出資'
        ? date.toISOString().slice(0, 10).replaceAll('-', '.') + 'の' + label
        : date.getUTCFullYear() + '年の' + label
    let group = keyMap.get(title)
    if (!group) {
      group = { title, entries: [], people: 0 }
      keyMap.set(title, group)
      batches.push(group)
    }
    group.entries.push(e)
    const people =
      (e.kind === 'migration' ||
        e.kind === 'travel' ||
        label === '収容力の増加') &&
      e.text.match(passengers)
    if (people) group.people += Number(people[1].replaceAll(',', ''))
  }
  return batches
}
export function summary(batch: Batch) {
  const e = batch.entries[0]
  if (batch.entries.length === 1) return eventText(e.text)
  const population = batch.people ? '・計' + count(batch.people) + '人' : ''
  return (
    batch.title +
    ' ' +
    batch.entries.length.toLocaleString('ja-JP') +
    '件' +
    population +
    '　最新　' +
    eventText(e.text)
  )
}

// The compact highlights keep wars and territorial shifts above rapidly
// recurring warnings and treaty changes. Raw mode is always chronological.
export function timeline(entries: Event[], kind: string, compact: boolean) {
  const batches = groupEvents(
    kind ? entries.filter((e) => matchesKind(e, kind)) : entries,
    compact,
  )
  if (kind !== 'important' || !compact) return batches
  const primary: Batch[] = [],
    secondary: Batch[] = []
  for (const b of batches) {
    const topic = turningPoint(b.entries[0])
    ;(topic === 'economic' ||
    topic === 'treaty' ||
    b.entries[0].kind === 'development'
      ? secondary
      : primary
    ).push(b)
  }
  return primary.concat(secondary)
}
