import { larder } from '../sim/spoilage'
import type { World, HistoryEvent, Base } from '../sim/types'
import type { Overview } from '../worker/overview'
import { bodyPopulation } from '../sim/bodyStats'
import { matchesKind, turningPoint } from '../worker/history'
import { headcount, creditAmount, percentPoints } from './credits'
import { names } from './common'

export const lenses = ['政治', '経済', '暮らし', '貿易・航路', '危機'] as const
export type Lens = (typeof lenses)[number]
export const legend: Record<Lens, string> = {
  政治: '居住人口が最多の国の色',
  経済: '1人当たり名目GDP　低 → 高',
  暮らし: '生活水準　低 → 高',
  '貿易・航路': '輸出額　小 → 大 ／ 線幅は積載率',
  危機: '赤は不足・封鎖・交戦・急落',
}
export function includesEvent(lens: Lens, e: HistoryEvent) {
  const topic = turningPoint(e)
  switch (lens) {
    case '政治':
      return (
        topic === 'sovereignty' ||
        topic === 'conflict' ||
        e.kind === 'diplomacy'
      )
    case '経済':
      return (
        topic === 'economic' ||
        topic === 'treaty' ||
        e.kind === 'development' ||
        /出資|投資|経済|銀行|債務|財政|関税/.test(e.text)
      )
    case '暮らし':
      return (
        matchesKind(e, 'crisis') ||
        ['migration', 'colony', 'travel'].includes(e.kind) ||
        /医療|人口|食料|住宅/.test(e.text)
      )
    case '貿易・航路':
      return (
        ['launch', 'travel', 'blockade'].includes(e.kind) ||
        /航路|船|貿易|関税|遭難|事故|貨物/.test(e.text)
      )
    case '危機':
      return (
        matchesKind(e, 'crisis') ||
        topic === 'conflict' ||
        /不足|飢餓|封鎖/.test(e.text)
      )
  }
}
export function change(value?: number, prev?: number) {
  return value != null && prev != null && prev > 0
    ? 100 * (value / prev - 1)
    : undefined
}
export const delta = (n?: number) =>
  n == null ? '' : (n >= 0.05 ? '+' : '') + percentPoints(n)
export type Target = 'nation' | 'body' | 'base' | 'ship'
export type Row = {
  id: string
  type: Target
  name: string
  value: string
  sort: number
  detail?: string
  color?: string
  growth?: number
}
function shortage(b: Base) {
  if (!b.population || b.unmanned) return ''
  const food = b.stock.food + larder(b).kept
  const empty = (['food', 'water', 'energy'] as const)
    .filter((k) => (k === 'food' ? food : b.stock[k]) <= 0)
    .map((k) => ({ food: '食料', water: '水', energy: '電力' })[k])
  return empty.length
    ? empty.join('・') + '在庫切れ'
    : (b.basicCoverage ?? 1) < 0.98
      ? '必需品不足'
      : food < 0.25 * b.reserves.food
        ? '食料備蓄不足'
        : ''
}
export function observe(w: World, info: Overview | undefined, lens: Lens) {
  const old = info?.previous
  const rows: Row[] = [],
    alerts: Row[] = [],
    countries: Row[] = [],
    bodies: Row[] = []
  const owned = new Map<string, Base[]>(),
    local = new Map<string, Base[]>()
  const danger = new Set<string>()
  const fighting = new Set(w.wars.flatMap((x) => [x.attacker, x.defender]))
  const pop = bodyPopulation(w)
  const heads: Record<string, number> = {}
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned') continue
    for (const [map, id] of [
      [owned, b.ownerId],
      [local, b.bodyId],
    ] as const) {
      const a = map.get(id) ?? []
      a.push(b)
      map.set(id, a)
    }
    heads[b.ownerId] = (heads[b.ownerId] ?? 0) + b.population
    const issue = shortage(b) || (b.blockade ? '封鎖' : '')
    if (issue) {
      danger.add(b.bodyId)
      alerts.push({
        id: b.id,
        type: 'base',
        name: b.name,
        value: issue,
        sort: b.basicCoverage ?? 1,
        detail: names[b.bodyId],
      })
    }
  }
  for (const d of Object.values(w.orbitalDepots ?? {}))
    heads[d.ownerId] = (heads[d.ownerId] ?? 0) + (d.habitat?.people ?? 0)
  function score(group: Base[]) {
    let n = 0,
      total = 0
    for (const b of group) {
      const v = info?.living[b.id]
      if (v != null) {
        total += v * b.population
        n += b.population
      }
    }
    return n ? total / n : undefined
  }
  const rate = w.usdPerCr ?? 1
  const compare = !!old?.nation && Object.values(old.nation).some((x) => x > 0)
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto || f.extinct) continue
    const id = f.id,
      sites = owned.get(id) ?? [],
      people = heads[id] ?? 0
    const growth = change(f.accounts?.real, old?.nation?.[id])
    const standard = score(sites)
    const per =
      f.accounts && (f.accounts.residents ?? people) > 0
        ? (f.accounts.gdp * rate) / (f.accounts.residents ?? people)
        : undefined
    const row: Row = {
      id,
      type: 'nation',
      name: f.name,
      color: f.color,
      value: headcount(people),
      sort: people,
      growth: change(people, old?.people[id]),
    }
    if (lens === '経済')
      Object.assign(row, {
        value: compare
          ? delta(growth) || '―'
          : per != null
            ? creditAmount(per) + ' Cr'
            : '―',
        sort: (compare ? growth : per) ?? Infinity,
        growth: undefined,
      })
    if (lens === '暮らし')
      Object.assign(row, {
        value: standard?.toFixed(1) ?? '―',
        sort: standard ?? Infinity,
        growth: undefined,
      })
    if (lens === '貿易・航路')
      Object.assign(row, {
        value: creditAmount((f.accounts?.exports ?? 0) * rate) + ' Cr',
        sort: f.accounts?.exports ?? 0,
        growth: undefined,
      })
    countries.push(row)
    const issue = [
      fighting.has(id) ? '交戦中' : '',
      growth != null && growth <= -5 ? '実質GDP ' + delta(growth) : '',
      f.bank?.crisis ? '信用収縮' : '',
    ]
      .filter(Boolean)
      .join('・')
    if (issue) {
      alerts.push({ ...row, value: issue, growth: undefined })
      for (const b of sites) danger.add(b.bodyId)
    }
  }
  if (lens === '貿易・航路')
    for (const row of countries) {
      const partner = info?.partners[row.id]
      if (partner && w.factions[partner.id])
        row.detail =
          '最大の輸入相手国 ' +
          w.factions[partner.id].name +
          '（直近30日 ' +
          creditAmount(partner.value * rate) +
          ' Cr）'
    }
  const colors: Record<string, string> = {}
  const levels: Record<string, number> = {}
  for (const [id, sites] of local) {
    const people = pop[id] ?? 0,
      a = w.bodyAccounts?.[id]
    bodies.push({
      id,
      type: 'body',
      name: names[id],
      value: headcount(people),
      sort: people,
      growth: change(people, old?.population?.[id]),
    })
    if (lens === '政治') {
      const totals: Record<string, number> = {}
      for (const b of sites)
        totals[b.ownerId] = (totals[b.ownerId] ?? 0) + b.population
      const leader = Object.keys(totals).sort(
        (a, b) => totals[b] - totals[a],
      )[0]
      colors[id] = w.factions[leader].color
    } else if (lens === '危機') {
      if (danger.has(id)) colors[id] = '#ff7773'
    } else {
      const n =
        lens === '暮らし'
          ? score(sites)
          : lens === '経済'
            ? a && (a.residents ?? people) > 0
              ? a.gdp / (a.residents ?? people)
              : undefined
            : a?.exports
      if (n != null) levels[id] = n
    }
  }
  const peak = lens === '暮らし' ? 100 : Math.max(1, ...Object.values(levels))
  for (const [id, n] of Object.entries(levels))
    colors[id] =
      'hsl(' + Math.round(22 + 151 * Math.max(0, n / peak)) + ' 84% 63%)'
  if (lens === '貿易・航路') {
    for (const ship of Object.values(w.ships)) {
      const r = ship.route
      if (!r || ship.kind !== 'cargo') continue
      rows.push({
        id: ship.id,
        type: 'ship',
        name: names[r.from] + ' → ' + names[r.to],
        value: w.factions[ship.ownerId].name,
        detail: ship.name,
        sort: r.depart,
      })
    }
  } else if (lens !== '危機') rows.push(...countries)
  const total = Object.values(pop).reduce((a, b) => a + b, 0)
  const sum = (v: Record<string, number>) =>
    Object.values(v).reduce((a, b) => a + b, 0)
  const growth =
    w.bodyAccounts && old?.body
      ? change(
          Object.values(w.bodyAccounts).reduce((s, a) => s + a.real, 0),
          sum(old.body),
        )
      : undefined
  alerts.sort(
    (a, b) =>
      Number(b.value.includes('食料')) - Number(a.value.includes('食料')) ||
      a.sort - b.sort,
  )
  return { rows, countries, bodies, alerts, colors, total, growth, compare }
}
