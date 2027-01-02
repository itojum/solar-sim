import { earthCountries, type EarthArea } from './earthCountries'
import type { ClauseName, UnionLevel } from './unionClauses'

export type UnionScope =
  | { kind: 'all' }
  | { kind: 'body'; body: string; orbit: boolean }
  | { kind: 'area'; area: EarthArea; home?: boolean; orbit?: boolean }

export interface UnionCharter {
  id: string
  name: string
  level: UnionLevel
  sharedRegion?: EarthArea | '地球'
  homeRequirement?: EarthArea
  admission: ('協力' | '貿易' | '関税同盟')[]
}

type Founders = UnionCharter & {
  candidates?: string[]
  countries: string[]
  global: ClauseName[]
  peace?: { scope: UnionScope; clauses: ClauseName[] }
}

// ISOの国IDは初期設定専用。国連もシミュレーションに存在する国だけで構成する。
export const earthUnions: Founders[] = [
  {
    id: 'UN',
    name: '国際連合',
    level: 1,
    sharedRegion: '地球',
    admission: ['協力'],
    countries: earthCountries.map((c) => c.id),
    global: ['定例会議', '事業単位の費用分担'],
    peace: { scope: { kind: 'all' }, clauses: ['停戦協議', '制裁協議'] },
  },
  {
    id: 'EU',
    candidates: ['tr'],
    name: '欧州連合',
    level: 4,
    sharedRegion: '欧州',
    homeRequirement: '欧州',
    admission: ['関税同盟'],
    countries: ['de', 'fr', 'it', 'es'],
    global: [
      '基本価値の尊重',
      '関税撤廃',
      '共通対外税率',
      '通商代表委任',
      '就労・居住の自由',
      '共同研究所',
    ],
    peace: {
      scope: { kind: 'area', area: '欧州', home: true, orbit: true },
      clauses: [
        '全面戦争禁止と局地戦の審議',
        '相手を限定しない共同防衛審議',
        '制裁協議',
      ],
    },
  },
  {
    id: 'AU',
    name: 'アフリカ連合',
    level: 1,
    sharedRegion: 'アフリカ',
    homeRequirement: 'アフリカ',
    admission: ['協力'],
    countries: ['eg', 'et', 'ng', 'za'],
    global: ['定例会議', '事業単位の費用分担'],
    peace: {
      scope: { kind: 'area', area: 'アフリカ' },
      clauses: ['停戦協議', '制裁協議'],
    },
  },
  {
    id: 'ASEAN',
    name: '東南アジア諸国連合',
    level: 2,
    sharedRegion: '東南アジア',
    homeRequirement: '東南アジア',
    admission: ['協力', '貿易'],
    countries: ['id', 'vn', 'th'],
    global: ['常設の協議会', '関税撤廃', '案件別の共同出資'],
    peace: {
      scope: { kind: 'area', area: '東南アジア' },
      clauses: ['30日の調停', '制裁協議'],
    },
  },
  {
    id: 'MERCOSUR',
    name: '南米南部共同市場',
    level: 3,
    sharedRegion: '南米',
    homeRequirement: '南米',
    admission: ['関税同盟'],
    countries: ['br', 'ar'],
    global: ['関税撤廃', '共通対外税率', '通商代表委任'],
    peace: {
      scope: { kind: 'area', area: '南米' },
      clauses: ['90日の調停と第三国承認', '制裁協議'],
    },
  },
  {
    id: 'USMCA',
    name: '米墨加協定',
    level: 2,
    sharedRegion: '北米',
    admission: ['貿易'],
    countries: ['us', 'mx', 'ca'],
    global: ['関税撤廃'],
  },
  {
    id: 'RCEP',
    name: '地域的な包括的経済連携',
    level: 2,
    admission: ['貿易'],
    countries: ['cn', 'jp', 'id', 'vn', 'th', 'kr', 'au'],
    global: ['関税撤廃'],
  },
  {
    id: 'CPTPP',
    name: '環太平洋パートナーシップ',
    level: 2,
    admission: ['貿易'],
    countries: ['ca', 'mx', 'jp', 'vn', 'gb', 'au'],
    global: ['関税撤廃'],
  },
  {
    id: 'BRICS',
    name: 'BRICS',
    level: 1,
    admission: ['協力'],
    countries: ['br', 'eg', 'et', 'za', 'cn', 'in', 'id', 'ru'],
    global: ['定例会議', '会計報告'],
  },
]
