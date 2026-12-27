import type { ToolLevel } from '../sim/workstations'
import type { Resource, Tech } from '../sim/types'

// Scenario weights in millions. Each city represents a wider catchment.
export type City = {
  name: string
  coordinates: [number, number]
  specialty: Resource
}
type Region = {
  color: string
  // Scenario assumptions for installed equipment, not national research.
  tools: [manufacturing: ToolLevel, offices: ToolLevel, farm: ToolLevel]
  millions: number
  // Installed second-generation designs and studies in another field.
  opening: [installed: Tech[], field: Tech, studies: number]
  cities: [City, City]
  settlements: string[]
  // Keep given names and surnames in the same language group.
  people: [string[], string[]][]
  familyFirst?: boolean
}
export const regions = {
  北アメリカ: {
    color: '#54d9ff',
    millions: 740,
    tools: [5, 5, 5],
    opening: [['navigation', 'medicine', 'weapons'], 'propulsion', 4],
    cities: [
      { name: 'ニューヨーク', coordinates: [40.7, -74], specialty: 'energy' },
      { name: 'メキシコシティ', coordinates: [19.4, -99.1], specialty: 'food' },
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
    tools: [2, 2, 2],
    opening: [['terraform'], 'mining', 1],
    cities: [
      { name: 'サンパウロ', coordinates: [-23.6, -46.6], specialty: 'food' },
      {
        name: 'ブエノスアイレス',
        coordinates: [-34.6, -58.4],
        specialty: 'metal',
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
      { name: 'パリ', coordinates: [48.9, 2.4], specialty: 'energy' },
      { name: 'ベルリン', coordinates: [52.5, 13.4], specialty: 'metal' },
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
    tools: [2, 2, 2],
    opening: [['life'], 'energy', 2],
    cities: [
      { name: 'リヤド', coordinates: [24.7, 46.7], specialty: 'fuel' },
      { name: 'ドバイ', coordinates: [25.2, 55.3], specialty: 'water' },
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
      { name: 'ラゴス', coordinates: [6.5, 3.4], specialty: 'metal' },
      { name: 'ナイロビ', coordinates: [-1.3, 36.8], specialty: 'food' },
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
      { name: 'ニューデリー', coordinates: [28.6, 77.2], specialty: 'food' },
      { name: 'ムンバイ', coordinates: [19.1, 72.9], specialty: 'energy' },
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
    tools: [3, 3, 3],
    opening: [['mining', 'navigation'], 'propulsion', 3],
    cities: [
      { name: 'モスクワ', coordinates: [55.8, 37.6], specialty: 'fuel' },
      {
        name: 'サンクトペテルブルク',
        coordinates: [59.9, 30.3],
        specialty: 'metal',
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
    millions: 1720,
    tools: [4, 3, 2],
    opening: [['shipbuilding', 'navigation', 'terraform'], 'energy', 3],
    cities: [
      { name: '北京', coordinates: [39.9, 116.4], specialty: 'metal' },
      { name: '上海', coordinates: [31.2, 121.5], specialty: 'energy' },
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
    millions: 150,
    tools: [5, 4, 4],
    opening: [['automation', 'life', 'energy'], 'shipbuilding', 5],
    cities: [
      { name: '東京', coordinates: [35.7, 139.7], specialty: 'energy' },
      { name: '大阪', coordinates: [34.7, 135.5], specialty: 'water' },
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
    tools: [3, 4, 5],
    opening: [['mining', 'terraform'], 'navigation', 2],
    cities: [
      { name: 'シドニー', coordinates: [-33.9, 151.2], specialty: 'metal' },
      { name: 'オークランド', coordinates: [-36.9, 174.8], specialty: 'water' },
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
