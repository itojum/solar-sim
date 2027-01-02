import type { ToolLevel } from '../sim/workstations'
import type { Resource, Tech } from '../sim/types'

// Scenario weights in millions. Each city represents a wider catchment.
export type City = {
  shipyard?: boolean
  capitalShare?: number
  linesPerThousand?: number
  name: string
  coordinates: [number, number]
  officeTools?: ToolLevel
  specialty: Resource
  focus: string
}
type Region = {
  color: string
  // Scenario assumptions for installed equipment, not national research.
  tools: [manufacturing: ToolLevel, offices: ToolLevel, farm: ToolLevel]
  millions: number
  // Installed second-generation designs and studies in another field.
  opening: [installed: Tech[], field: Tech, studies: number]
  cities: [City, City, ...City[]]
  settlements: string[]
  // Keep given names and surnames in the same language group.
  people: [string[], string[]][]
  familyFirst?: boolean
}
// Percent of the region represented by each city, in scenario order.
export const populationShares = {
  2: [60, 40],
  3: [45, 35, 20],
  4: [35, 30, 20, 15],
  5: [30, 25, 20, 15, 10],
  6: [25, 20, 18, 15, 12, 10],
  // Pacific catchments, ordered by founding slot, not size.
  7: [8, 6, 6, 3, 32, 32, 13],
} as const

export const regions = {
  北アメリカ: {
    color: '#54d9ff',
    millions: 740,
    tools: [5, 5, 5],
    opening: [['navigation', 'medicine', 'weapons'], 'propulsion', 4],
    cities: [
      {
        name: 'ニューヨーク',
        coordinates: [40.7, -74],
        specialty: 'energy',
        focus: '航法装置',
      },
      {
        name: 'メキシコシティ',
        coordinates: [19.4, -99.1],
        specialty: 'food',
        focus: '家庭用品',
      },
      {
        name: 'ロサンゼルス',
        coordinates: [34.1, -118.2],
        specialty: 'energy',
        focus: '推進器',
      },
      {
        name: 'ヒューストン',
        coordinates: [29.8, -95.4],
        specialty: 'fuel',
        focus: '化学薬品',
      },
      {
        name: 'トロント',
        coordinates: [43.7, -79.4],
        specialty: 'metal',
        focus: '鋼材',
      },
    ],
    settlements: [
      'ホライゾン',
      'オーロラ',
      'リバティ',
      'エスペランサ',
      'エストレージャ',
      'シエラ',
    ],
    people: [
      [
        ['マヤ', 'ジェームズ', 'エミリー', 'ノア'],
        ['カーター', 'ブルックス', 'モーガン', 'チェン'],
      ],
      [
        ['ルシア', 'ディエゴ', 'アナ'],
        ['ロペス', 'ラミレス', 'ガルシア'],
      ],
    ],
  },
  南アメリカ: {
    color: '#56e8b3',
    millions: 530,
    tools: [3, 3, 3],
    opening: [['terraform'], 'mining', 1],
    cities: [
      {
        name: 'サンパウロ',
        coordinates: [-23.6, -46.6],
        specialty: 'food',
        focus: '加工食品',
      },
      {
        name: 'ブエノスアイレス',
        coordinates: [-34.6, -58.4],
        specialty: 'metal',
        focus: '鋼材',
      },
      {
        name: 'リマ',
        coordinates: [-12, -77],
        specialty: 'metal',
        focus: '銅',
      },
      {
        name: 'ボゴタ',
        coordinates: [4.7, -74.1],
        specialty: 'food',
        focus: '加工食品',
      },
    ],
    settlements: [
      'アルヴォラーダ',
      'クルゼイロ・ド・スル',
      'イパネマ',
      'アンデス',
      'ルス・デル・スール',
      'パタゴニア',
    ],
    people: [
      [
        ['ジョアン', 'ベアトリス', 'ルーカス'],
        ['シウバ', 'ソウザ', 'ペレイラ'],
      ],
      [
        ['ソフィア', 'マテオ', 'エレナ'],
        ['ロハス', 'フェルナンデス', 'バルガス'],
      ],
    ],
  },
  ヨーロッパ: {
    color: '#b194ff',
    millions: 740,
    tools: [4, 5, 5],
    opening: [['energy', 'life'], 'navigation', 3],
    cities: [
      {
        name: 'パリ',
        coordinates: [48.9, 2.4],
        specialty: 'energy',
        focus: '医薬品',
      },
      {
        name: 'ベルリン',
        coordinates: [52.5, 13.4],
        specialty: 'metal',
        focus: '精密機械',
      },
      {
        name: 'ロンドン',
        coordinates: [51.5, -0.1],
        specialty: 'energy',
        focus: '医薬品',
      },
      {
        name: 'ローマ',
        coordinates: [41.9, 12.5],
        specialty: 'food',
        focus: '衣料品',
      },
      {
        name: 'ワルシャワ',
        coordinates: [52.2, 21],
        specialty: 'metal',
        focus: '蓄電池',
      },
    ],
    settlements: [
      'エトワール',
      'リュミエール',
      'モルゲンロート',
      'シュテルン',
      'アストラ',
      'アルバ',
    ],
    people: [
      [
        ['クレール', 'ルイ', 'カミーユ'],
        ['モロー', 'デュボワ', 'ローラン'],
      ],
      [
        ['ハンナ', 'フェリックス', 'レオン'],
        ['ウェーバー', 'シュミット', 'ミュラー'],
      ],
    ],
  },
  中東: {
    color: '#ffbd57',
    millions: 490,
    tools: [3, 3, 2],
    opening: [['life'], 'energy', 2],
    cities: [
      {
        name: 'リヤド',
        coordinates: [24.7, 46.7],
        specialty: 'fuel',
        focus: '炭化水素',
      },
      {
        name: 'ドバイ',
        officeTools: 4,
        coordinates: [25.2, 55.3],
        specialty: 'water',
        focus: 'ガラス',
      },
      {
        name: 'テヘラン',
        coordinates: [35.7, 51.4],
        specialty: 'fuel',
        focus: '樹脂',
      },
    ],
    settlements: [
      'ヌール',
      'アマル',
      'ヒラール',
      'ナジュム',
      'サラーム',
      'シュルーク',
    ],
    people: [
      [
        ['ライラ', 'オマル', 'マリアム', 'ハサン', 'ヌーラ'],
        ['アル＝ハルビ', 'アル＝マンスーリ', 'ハッダード', 'アル＝ナイミ'],
      ],
    ],
  },
  アフリカ: {
    color: '#ff8e5a',
    millions: 1820,
    tools: [0, 0, 0],
    opening: [['mining'], 'life', 1],
    cities: [
      {
        name: 'ラゴス',
        coordinates: [6.5, 3.4],
        specialty: 'metal',
        focus: '鋼材',
      },
      {
        name: 'ナイロビ',
        coordinates: [-1.3, 36.8],
        specialty: 'food',
        focus: '加工食品',
      },
      {
        name: 'カイロ',
        coordinates: [30, 31.2],
        specialty: 'water',
        focus: '肥料',
      },
      {
        name: 'キンシャサ',
        coordinates: [-4.3, 15.3],
        specialty: 'metal',
        focus: '銅',
      },
      {
        name: 'ヨハネスブルグ',
        coordinates: [-26.2, 28],
        specialty: 'metal',
        focus: '希土類',
      },
      {
        name: 'アディスアベバ',
        coordinates: [9, 38.8],
        specialty: 'food',
        focus: '繊維',
      },
    ],
    settlements: [
      'ウモジャ',
      'アマニ',
      'ニーオタ',
      'トゥマイニ',
      'イレティ',
      'アヨ',
    ],
    people: [
      [
        ['アデオラ', 'ボラ', 'トゥンデ'],
        ['アデバヨ', 'オグンレイェ', 'アデイェミ'],
      ],
      [
        ['ワンジク', 'カマウ', 'ニェリ'],
        ['ムワンギ', 'キマニ', 'カリウキ'],
      ],
    ],
  },
  インド: {
    color: '#ffe16e',
    millions: 1770,
    tools: [1, 0, 1],
    opening: [['medicine'], 'propulsion', 2],
    cities: [
      {
        name: 'ニューデリー',
        coordinates: [28.6, 77.2],
        specialty: 'food',
        focus: '繊維',
      },
      {
        name: 'ムンバイ',
        coordinates: [19.1, 72.9],
        specialty: 'energy',
        focus: '医薬品',
      },
      {
        name: 'ベンガルール',
        coordinates: [13, 77.6],
        specialty: 'energy',
        focus: '電子部品',
      },
      {
        name: 'コルカタ',
        coordinates: [22.6, 88.4],
        specialty: 'food',
        focus: '加工食品',
      },
      {
        name: 'チェンナイ',
        coordinates: [13.1, 80.3],
        specialty: 'metal',
        focus: '船体部材',
      },
    ],
    settlements: [
      'アーカーシュ',
      'プラカーシュ',
      'チャンドラ',
      'スーリヤ',
      'ウシャー',
      'ターラー',
    ],
    people: [
      [
        ['プリヤ', 'アルジュン', 'アニタ', 'ローハン', 'ミーラ'],
        ['シャルマ', 'パテル', 'デーシュムク', 'グプタ', 'シン'],
      ],
    ],
  },
  ロシア: {
    color: '#6b93ff',
    millions: 180,
    tools: [3, 4, 3],
    opening: [['mining', 'navigation'], 'propulsion', 3],
    cities: [
      {
        name: 'モスクワ',
        coordinates: [55.8, 37.6],
        specialty: 'fuel',
        focus: '樹脂',
      },
      {
        name: 'サンクトペテルブルク',
        coordinates: [59.9, 30.3],
        specialty: 'metal',
        focus: '船体部材',
      },
      {
        name: 'ノヴォシビルスク',
        coordinates: [55, 82.9],
        specialty: 'metal',
        focus: '精密機械',
      },
    ],
    settlements: [
      'ズヴェズダ',
      'ヴォスホート',
      'ミール',
      'ナジェージダ',
      'スプートニク',
      'ザリャー',
    ],
    people: [
      [
        ['イワン', 'アレクセイ', 'ミハイル'],
        ['ペトロフ', 'ソコロフ', 'モロゾフ'],
      ],
      [
        ['アンナ', 'エレーナ', 'イリーナ'],
        ['ペトロワ', 'ソコロワ', 'モロゾワ'],
      ],
    ],
  },
  中国: {
    color: '#ff767e',
    millions: 1145,
    tools: [4, 3, 2],
    opening: [['shipbuilding', 'navigation', 'terraform'], 'energy', 3],
    cities: [
      {
        name: '北京',
        officeTools: 4,
        coordinates: [39.9, 116.4],
        specialty: 'metal',
        focus: '鋼材',
      },
      {
        name: '上海',
        officeTools: 4,
        coordinates: [31.2, 121.5],
        specialty: 'energy',
        focus: '電子部品',
      },
      {
        name: '深圳',
        officeTools: 4,
        coordinates: [22.5, 114.1],
        specialty: 'energy',
        focus: '半導体',
      },
      {
        name: '成都',
        coordinates: [30.7, 104.1],
        specialty: 'food',
        focus: '加工食品',
      },
      {
        name: '武漢',
        coordinates: [30.6, 114.3],
        specialty: 'metal',
        focus: '鋼材',
      },
    ],
    settlements: ['天河', '玉兎', '長風', '星海', '昆侖', '凌雲'],
    familyFirst: true,
    people: [
      [
        ['宇航', '静', '浩然', '雨欣', '明', '若曦'],
        ['王', '陳', '張', '李', '劉', '林'],
      ],
    ],
  },
  日本: {
    color: '#e996e4',
    millions: 725,
    tools: [3, 5, 4],
    opening: [['automation', 'life', 'energy'], 'shipbuilding', 5],
    cities: [
      {
        name: '東京',
        coordinates: [35.7, 139.7],
        specialty: 'energy',
        focus: 'ロボット',
      },
      {
        name: '大阪',
        coordinates: [34.7, 135.5],
        specialty: 'water',
        focus: '化学薬品',
      },
      {
        name: 'ソウル',
        coordinates: [37.57, 126.98],
        specialty: 'energy',
        focus: '電子部品',
      },
      {
        name: '台北',
        coordinates: [25.03, 121.56],
        specialty: 'energy',
        focus: '半導体',
      },
      {
        name: 'ジャカルタ',
        coordinates: [-6.21, 106.85],
        officeTools: 3,
        specialty: 'fuel',
        focus: '加工食品',
      },
      {
        name: 'バンコク',
        coordinates: [13.76, 100.5],
        officeTools: 4,
        specialty: 'food',
        focus: '化学薬品',
      },
      {
        name: 'マニラ',
        coordinates: [14.6, 120.98],
        officeTools: 3,
        specialty: 'water',
        focus: '電子部品',
      },
    ],
    settlements: [
      'あかつき',
      'かぐや',
      'みらい',
      'やまと',
      'しらぬい',
      'はやぶさ',
    ],
    familyFirst: true,
    people: [
      [
        ['遥', '翔太', '美咲', '蓮', '明日香', '悠人'],
        ['佐藤', '田中', '高橋', '山本', '鈴木', '小林'],
      ],
    ],
  },
  オセアニア: {
    color: '#58dbc9',
    millions: 60,
    tools: [4, 5, 5],
    opening: [['mining', 'terraform'], 'navigation', 2],
    cities: [
      {
        name: 'シドニー',
        coordinates: [-33.9, 151.2],
        specialty: 'metal',
        focus: 'アルミ合金',
      },
      {
        name: 'オークランド',
        coordinates: [-36.9, 174.8],
        specialty: 'water',
        focus: '加工食品',
      },
    ],
    settlements: [
      'サザンクロス',
      'コーラル',
      'ワトル',
      'アオテアロア',
      'モアナ',
      'マタリキ',
    ],
    people: [
      [
        ['グレース', 'オリバー', 'アメリア'],
        ['ウィルソン', 'テイラー', 'キャンベル'],
      ],
      [
        ['アロハ', 'タネ', 'マイア'],
        ['ランギ', 'タマティ', 'テ・ランギ'],
      ],
    ],
  },
} satisfies Record<string, Region>
export type RegionId = keyof typeof regions
export function regionOf(f: { region?: RegionId }): Region | undefined {
  return f.region ? regions[f.region] : undefined
}

// Initial nominal asking prices relative to the common catalogue. Calibrated
// jointly with installed tools, not estimates of observed exchange rates.
// Market clearing and contract renewals determine subsequent local prices.
export const openingQuotes: Record<RegionId, number> = {
  北アメリカ: 1.25,
  南アメリカ: 0.95,
  ヨーロッパ: 1.03,
  中東: 1.22,
  アフリカ: 0.54,
  インド: 0.5,
  ロシア: 1,
  中国: 0.9,
  日本: 1.04,
  オセアニア: 1.28,
}
