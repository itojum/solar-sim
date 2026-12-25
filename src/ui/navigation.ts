// Each detail page has one home. Statistics are exclusively time series.
// Distinct route IDs make browser-like backtracking independent of labels.
export const details = {
  世界統計: [
    '全体像',
    '国家一覧',
    '天体一覧',
    '国家・天体ランキング',
    '生産・貿易',
    '雇用・賃金',
    'サービス',
    '医療・健康',
    '技術・軍事',
    '紛争・独立',
  ],
  国別統計: [
    '基本情報',
    '領土',
    '主要人物',
    '外交',
    '軍事',
    '技術',
    '施設',
    'サービス',
    '医療・健康',
    '資源',
    '経済',
    '財政',
    '貿易・関税',
    '天体別',
    '歴史',
  ],
  天体統計: [
    '基本情報',
    '天体環境',
    '拠点',
    '施設',
    'サービス',
    '医療・健康',
    '資源',
    '経済',
    '市場',
    '貿易',
    '国別',
    '衛星比較',
    '歴史',
  ],
  拠点別統計: [
    '基本情報',
    '施設',
    'サービス',
    '医療・健康',
    '資源',
    '経済',
    '貿易',
    '歴史',
  ],
  航路: [
    '艦隊',
    '貨物船の運航',
    '定期航路・造船',
    '資源の流れ',
    '打ち上げ適期',
  ],
  歴史: ['年表', '系統図'],
} as const
export type Section = keyof typeof details
export const labels: Record<Section, string> = {
  世界統計: '世界',
  国別統計: '国',
  天体統計: '天体',
  拠点別統計: '拠点',
  航路: '航路',
  歴史: '歴史',
}
const dataPages = {
  世界統計: [
    '人口・GDP推移',
    '人口動態',
    '医療・健康推移',
    '雇用・賃金推移',
    '貿易推移',
    '研究・設備推移',
  ],
  国別統計: [
    '人口',
    '人口動態',
    '医療・健康推移',
    'GDP推移',
    '雇用・賃金推移',
    '財政推移',
    '貿易推移',
    '研究・設備推移',
  ],
  天体統計: [
    '人口',
    '人口動態',
    '医療・健康推移',
    'GDP推移',
    '雇用・賃金推移',
    '貿易推移',
    '市場価格推移',
    '研究・設備推移',
  ],
  拠点別統計: [
    '人口',
    '人口動態',
    '医療・健康推移',
    'GDP推移',
    '雇用・賃金推移',
    '貿易推移',
    '研究・設備推移',
  ],
} as const
const counterpart: Record<string, string> = {
  '医療・健康': '医療・健康推移',
  '医療・健康推移': '医療・健康',
  技術: '研究・設備推移',
  '研究・設備推移': '技術',
  経済: 'GDP推移',
  GDP推移: '経済',
  財政: '財政推移',
  財政推移: '財政',
  '雇用・賃金': '雇用・賃金推移',
  '雇用・賃金推移': '経済',
  貿易: '貿易推移',
  '貿易・関税': '貿易推移',
  '生産・貿易': '貿易推移',
  市場: '市場価格推移',
  市場価格推移: '市場',
}
// The side list reads in topics. Order inside a topic follows the page list.
const topics: Partial<
  Record<Section, readonly (readonly [string, readonly string[]])[]>
> = {
  世界統計: [
    ['概要', ['全体像', '国家一覧', '天体一覧', '国家・天体ランキング']],
    ['経済', ['生産・貿易', '雇用・賃金']],
    ['暮らし', ['サービス', '医療・健康']],
    ['対外・技術', ['技術・軍事', '紛争・独立']],
  ],
  国別統計: [
    ['概要', ['基本情報', '領土', '主要人物', '歴史']],
    ['経済', ['経済', '財政', '貿易・関税', '施設', '資源', '天体別']],
    ['暮らし', ['サービス', '医療・健康']],
    ['対外・技術', ['外交', '軍事', '技術']],
  ],
  天体統計: [
    ['概要', ['基本情報', '天体環境', '拠点', '国別', '歴史']],
    ['経済', ['経済', '市場', '貿易', '施設', '資源']],
    ['暮らし', ['サービス', '医療・健康']],
    ['比較', ['衛星比較']],
  ],
  拠点別統計: [
    ['概要', ['基本情報', '歴史']],
    ['経済', ['経済', '貿易', '施設', '資源']],
    ['暮らし', ['サービス', '医療・健康']],
  ],
}
const chartTopics = [
  ['人口・健康', ['人口・GDP推移', '人口', '人口動態', '医療・健康推移']],
  [
    '経済',
    ['GDP推移', '雇用・賃金推移', '財政推移', '貿易推移', '市場価格推移'],
  ],
  ['技術', ['研究・設備推移']],
] as const
export function pageGroups(section: Section, detail: boolean) {
  const pages = detail ? detailPages(section) : statisticsPages(section)
  const groups = detail ? topics[section] : chartTopics
  if (!groups) return [{ name: '項目', pages }]
  return groups
    .map(([name, keys]) => ({
      name: name as string,
      pages: (keys as readonly string[]).filter((k) => pages.includes(k)),
    }))
    .filter((g) => g.pages.length)
}
export type Subject = keyof typeof dataPages
export const isSubject = (section: Section): section is Subject =>
  section in dataPages
export const detailPages = (section: Section): readonly string[] =>
  details[section]
export const statisticsPages = (section: Section): readonly string[] =>
  isSubject(section) ? dataPages[section] : []
export const sections = Object.fromEntries(
  (Object.keys(details) as Section[]).map((key) => [
    key,
    [...detailPages(key), ...statisticsPages(key)],
  ]),
) as Record<Section, string[]>
export type Place = {
  section: Section
  page: string
  nation: string
  body: string
  base?: string
  parent?: string
}
export type Navigation = { current: Place; trail: Place[]; years: number }
export const start: Navigation = {
  current: { section: '世界統計', page: '全体像', nation: '', body: 'earth' },
  trail: [],
  years: 0,
}
export const isDetail = (place: Place) =>
  detailPages(place.section).includes(place.page)
export function visit(nav: Navigation, change: Partial<Place>): Navigation {
  const { current, trail } = nav
  const next = {
    ...current,
    base:
      (change.section ?? current.section) === '拠点別統計'
        ? current.base
        : undefined,
    ...change,
  }
  if (
    (change.section && !change.page) ||
    !sections[next.section].includes(next.page)
  ) {
    next.page = details[next.section][0]
  }
  if (
    next.section === current.section &&
    next.page === current.page &&
    next.nation === current.nation &&
    next.body === current.body &&
    next.base === current.base &&
    next.parent === current.parent
  )
    return nav
  return { ...nav, current: next, trail: [...trail.slice(-39), current] }
}
export function back(nav: Navigation): Navigation {
  const current = nav.trail.at(-1)
  return current ? { ...nav, current, trail: nav.trail.slice(0, -1) } : nav
}

export function switchView(nav: Navigation, detail: boolean) {
  const { current, trail } = nav
  if (isDetail(current) === detail) return nav
  const last = trail.at(-1)
  if (detail && last && !isSubject(last.section)) return visit(nav, last)
  const section = isSubject(current.section) ? current.section : '世界統計'
  const previous = trail.findLast(
    (p) => p.section === section && isDetail(p) === detail,
  )
  const pages = detail ? details[section] : dataPages[section]
  // Both series share one detail page. Restore the series the user came from.
  if (current.page === '経済' && previous?.page === '雇用・賃金推移')
    return visit(nav, { section, page: previous.page })
  const paired =
    current.page === '貿易推移'
      ? section === '国別統計'
        ? '貿易・関税'
        : section === '世界統計'
          ? '生産・貿易'
          : '貿易'
      : current.page === '雇用・賃金推移' && section === '世界統計'
        ? '雇用・賃金'
        : counterpart[current.page]
  return visit(nav, { section, page: paired ?? previous?.page ?? pages[0] })
}

// Subject tabs remember their own location. Following an explicit link to a
// capital or another country instead starts at that subject's first page.
export function switchSection(
  nav: Navigation,
  section: Section,
  initialNation: string,
) {
  const { current, trail } = nav
  if (section === current.section) return nav
  const pages = isDetail(current)
    ? detailPages(section)
    : statisticsPages(section)
  if (!pages.length) return nav
  const last = trail.findLast((p) => p.section === section)
  const previous = trail.findLast(
    (p) => p.section === section && pages.includes(p.page),
  )
  return visit(nav, {
    section,
    page: previous?.page ?? pages[0],
    nation: current.nation || initialNation,
    body:
      section === '天体統計' || section === '拠点別統計'
        ? (last?.body ?? current.body)
        : current.body,
    base: section === '拠点別統計' ? last?.base : undefined,
  })
}
