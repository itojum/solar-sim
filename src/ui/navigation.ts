// Each detail page has one home. Statistics are exclusively time series.
// Distinct route IDs make browser-like backtracking independent of labels.
export const details = {
  世界統計: [
    '全体像',
    '国家一覧',
    '天体一覧',
    '国家・天体ランキング',
    '企業ランキング',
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
    '地域市場',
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
    '品目別産出量',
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
    '地域市場の推移',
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
  地域市場: '地域市場の推移',
  地域市場の推移: '地域市場',
  財政: '財政推移',
  財政推移: '財政',
  '雇用・賃金': '雇用・賃金推移',
  '雇用・賃金推移': '経済',
  貿易: '貿易推移',
  '貿易・関税': '貿易推移',
  '品目別産出量': '生産・貿易',
  '生産・貿易': '貿易推移',
  市場: '市場価格推移',
  市場価格推移: '市場',
}
// One entry of the side list gathers the pages about one topic. Its tabs are
// either whole pages or parts of a long page, always a single row of them.
// Page IDs stay as routes, so links and the back button keep working.
type Tab = readonly [page: string, part?: string]
const trades = ['収支', '相手国', '供給契約', '取引'].map(
  (part) => ['貿易', part] as const,
)
const menus: Record<Section, readonly (readonly [string, readonly Tab[]])[]> = {
  世界統計: [
    [
      '全体像',
      [
        ['全体像', '概況'],
        ['全体像', '国別・天体別'],
      ],
    ],
    [
      '一覧・順位',
      [
        ['国家一覧'],
        ['天体一覧'],
        ['国家・天体ランキング'],
        ['企業ランキング'],
      ],
    ],
    ['経済', [['生産・貿易'], ['雇用・賃金', '雇用'], ['雇用・賃金', '家計']]],
    [
      '暮らし',
      [['サービス'], ['医療・健康', '医療'], ['医療・健康', '医療保険・技術']],
    ],
    ['技術・紛争', [['技術・軍事'], ['紛争・独立']]],
  ],
  国別統計: [
    [
      '基本情報',
      [
        ['基本情報', '概況'],
        ['基本情報', '政治'],
        ['基本情報', '人口'],
        ['領土'],
        ['天体別'],
        ['主要人物'],
        ['歴史'],
      ],
    ],
    [
      '経済',
      [
        ['経済', '概況'],
        ['経済', '投資・銀行'],
        ['経済', '雇用'],
        ['経済', '家計'],
      ],
    ],
    [
      '財政',
      [
        ['財政', '収支'],
        ['財政', '国債・金融'],
        ['財政', '指標'],
      ],
    ],
    [
      '貿易・関税',
      [
        ['貿易・関税', '収支'],
        ['貿易・関税', '相手国'],
        ['貿易・関税', '関税の根拠'],
        ['貿易・関税', '供給契約'],
        ['貿易・関税', '取引'],
        ['地域市場'],
      ],
    ],
    [
      '施設',
      [
        ['施設', '施設一覧'],
        ['施設', '設備'],
        ['施設', '建設計画'],
      ],
    ],
    ['資源', [['資源']]],
    [
      '暮らし',
      [['サービス'], ['医療・健康', '医療'], ['医療・健康', '医療保険・技術']],
    ],
    ['外交・軍事', [['外交'], ['軍事']]],
    [
      '技術',
      [
        ['技術', '研究状況'],
        ['技術', '技術系統'],
      ],
    ],
  ],
  天体統計: [
    ['基本情報', [['基本情報'], ['天体環境'], ['拠点'], ['国別'], ['歴史']]],
    [
      '経済',
      [
        ['経済', '概況'],
        ['経済', '雇用'],
        ['経済', '家計'],
        ['経済', '比較'],
      ],
    ],
    ['市場・貿易', [['市場', '相場'], ['市場', '交易便'], ...trades]],
    [
      '施設',
      [
        ['施設', '施設一覧'],
        ['施設', '設備'],
        ['施設', '建設計画'],
      ],
    ],
    [
      '資源',
      [
        ['資源', '品目別'],
        ['資源', '備蓄'],
      ],
    ],
    [
      '暮らし',
      [['サービス'], ['医療・健康', '医療'], ['医療・健康', '医療保険・技術']],
    ],
    ['衛星比較', [['衛星比較']]],
  ],
  拠点別統計: [
    [
      '基本情報',
      [
        ['基本情報', '概況'],
        ['基本情報', '人口'],
        ['基本情報', '生活維持'],
        ['基本情報', '環境・制度'],
        ['歴史'],
      ],
    ],
    [
      '経済',
      [
        ['経済', '概況'],
        ['経済', '雇用'],
        ['経済', '家計'],
        ['経済', '比較'],
      ],
    ],
    ['貿易', trades],
    [
      '施設',
      [
        ['施設', '施設一覧'],
        ['施設', '設備'],
        ['施設', '建設計画'],
      ],
    ],
    ['資源', [['資源']]],
    [
      '暮らし',
      [['サービス'], ['医療・健康', '医療'], ['医療・健康', '医療保険・技術']],
    ],
  ],
  航路: [
    ['艦隊', [['艦隊']]],
    [
      '貨物船の運航',
      [
        ['貨物船の運航', '運航記録'],
        ['貨物船の運航', '船級'],
      ],
    ],
    ['定期航路・造船', [['定期航路・造船']]],
    [
      '資源の流れ',
      [
        ['資源の流れ', '品目別'],
        ['資源の流れ', '航路別'],
      ],
    ],
    ['打ち上げ適期', [['打ち上げ適期']]],
  ],
  歴史: [
    ['年表', [['年表']]],
    ['系統図', [['系統図']]],
  ],
}
const tabNames: Record<string, string> = {
  国家一覧: '国家',
  天体一覧: '天体',
  '国家・天体ランキング': '順位',
  天体別: '天体別の集計',
  国別: '国別の集計',
}
export type Topic = {
  name: string
  tabs: { page: string; part?: string; name: string }[]
}
export function topics(section: Section, detail: boolean): Topic[] {
  if (!detail)
    return statisticsPages(section).map((page) => ({
      name: page,
      tabs: [{ page, name: page }],
    }))
  return menus[section].map(([name, tabs]) => ({
    name,
    tabs: tabs.map(([page, part]) => ({
      page,
      part,
      name:
        section === '天体統計' && page === '基本情報'
          ? '概況'
          : part === '収支' && page === '貿易'
            ? '貿易収支'
            : (part ?? tabNames[page] ?? page),
    })),
  }))
}
export const partsOf = (section: Section, page: string) =>
  menus[section].flatMap(([, tabs]) =>
    tabs.flatMap(([key, part]) => (key === page && part ? [part] : [])),
  )
// The open part. A page without parts has none, a new page starts at its first.
export function partOf({ section, page, part }: Place) {
  const parts = partsOf(section, page)
  return part && parts.includes(part) ? part : parts[0]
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
  part?: string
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
    // Another subject opens at the same part; another page at its first.
    part: change.section || change.page ? undefined : current.part,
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
    next.parent === current.parent &&
    partOf(next) === partOf(current)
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
  if (current.page === '生産・貿易' && previous?.page === '品目別産出量')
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
  return visit(nav, {
    section,
    page: paired ?? previous?.page ?? pages[0],
    part: detail && current.page === '雇用・賃金推移' ? '雇用' : undefined,
  })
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
