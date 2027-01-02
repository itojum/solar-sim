import type { City, RegionId } from './regions'

export type EarthArea =
  | '北米'
  | '南米'
  | 'アフリカ'
  | '東アジア'
  | '南アジア'
  | '東南アジア'
  | '西アジア'
  | '欧州'
  | 'オセアニア'

export type EarthCity = City & {
  id: string
  area: EarthArea
  share: number // Percent of national population.
  population: number // People before transferring the orbital crew.
}

export type EarthCountry = {
  id: string
  name: string
  color: string
  region: RegionId // Legacy scenario template, separate from territorial areas.
  population: number
  gdpMillion: number // Nominal annual GDP in millions of 2026 USD.
  cities: EarthCity[] // Capital first.
}

type CitySeed = [
  slug: string,
  name: string,
  area: EarthArea,
  share: number,
  coordinates: City['coordinates'],
  specialty: City['specialty'],
  focus: string,
]

// Office equipment may differ from the national default.
const officeTools: Record<string, City['officeTools']> = {
  ottawa: 4,
  nagoya: 5,
  ankara: 4,
  paris: 5,
  novosibirsk: 4,
  rome: 5,
  bangkok: 2,
}

function country(
  id: string,
  name: string,
  color: string,
  region: RegionId,
  population: number,
  gdpMillion: number,
  seeds: CitySeed[],
): EarthCountry {
  // Largest remainder, with ties resolved in scenario order. Products
  // fit in safe integers, so no fractional comparison is needed.
  const cities = seeds.map(
    ([slug, name, area, share, coordinates, specialty, focus]) => ({
      id: id + '-' + slug,
      officeTools: officeTools[slug],
      name,
      area,
      share,
      coordinates,
      specialty,
      focus,
      population: Math.floor((population * share) / 100),
    }),
  )
  const missing = population - cities.reduce((n, c) => n + c.population, 0)
  const remainder = (c: EarthCity) => (population * c.share) % 100
  const ranked = [...cities].sort((a, b) => remainder(b) - remainder(a))
  for (let i = 0; i < missing; i++) ranked[i].population++
  return { id, name, color, region, population, gdpMillion, cities }
}

// UN WPP 2024 mid-2026 population and IMF WEO Oct 2026 estimates as
// transcribed in culture-and-unions.md v0.10. Shares, specializations and
// templates are scenario assumptions. Coordinates are approximate degrees.
export const earthCountries: EarthCountry[] = [
  country('us', '米国', '#54d9ff', '北アメリカ', 349_035_494, 32_642_373, [
    ['washington', 'ワシントン', '北米', 25, [38.9, -77], 'energy', '航法装置'],
    ['new-york', 'ニューヨーク', '北米', 40, [40.7, -74], 'energy', '航法装置'],
    [
      'los-angeles',
      'ロサンゼルス',
      '北米',
      35,
      [34.1, -118.2],
      'energy',
      '推進器',
    ],
  ]),
  country('ca', 'カナダ', '#f58089', '北アメリカ', 40_467_728, 2_490_256, [
    ['ottawa', 'オタワ', '北米', 45, [45.4, -75.7], 'water', '電子部品'],
    ['toronto', 'トロント', '北米', 55, [43.7, -79.4], 'metal', '鋼材'],
  ]),
  country('mx', 'メキシコ', '#58d995', '北アメリカ', 132_997_658, 2_176_236, [
    [
      'mexico-city',
      'メキシコシティ',
      '北米',
      60,
      [19.4, -99.1],
      'food',
      '家庭用品',
    ],
    ['monterrey', 'モンテレイ', '北米', 40, [25.7, -100.3], 'metal', '鋼材'],
  ]),
  country('br', 'ブラジル', '#a8d455', '南アメリカ', 213_562_666, 2_654_761, [
    ['brasilia', 'ブラジリア', '南米', 35, [-15.8, -47.9], 'food', '肥料'],
    ['sao-paulo', 'サンパウロ', '南米', 65, [-23.6, -46.6], 'food', '加工食品'],
  ]),
  country('ar', 'アルゼンチン', '#89c1ef', '南アメリカ', 46_003_734, 768_206, [
    [
      'buenos-aires',
      'ブエノスアイレス',
      '南米',
      65,
      [-34.6, -58.4],
      'metal',
      '鋼材',
    ],
    ['cordoba', 'コルドバ', '南米', 35, [-31.4, -64.2], 'food', '加工食品'],
  ]),
  country('eg', 'エジプト', '#f7b553', '中東', 120_101_175, 442_886, [
    ['cairo', 'カイロ', 'アフリカ', 65, [30, 31.2], 'water', '肥料'],
    [
      'alexandria',
      'アレクサンドリア',
      'アフリカ',
      35,
      [31.2, 29.9],
      'fuel',
      '化学薬品',
    ],
  ]),
  country('et', 'エチオピア', '#d1ba6a', 'アフリカ', 138_902_185, 127_145, [
    [
      'addis-ababa',
      'アディスアベバ',
      'アフリカ',
      55,
      [9, 38.8],
      'food',
      '繊維',
    ],
    [
      'dire-dawa',
      'ディレダワ',
      'アフリカ',
      45,
      [9.6, 41.9],
      'food',
      '加工食品',
    ],
  ]),
  country('ng', 'ナイジェリア', '#48ba92', 'アフリカ', 242_431_832, 386_671, [
    ['abuja', 'アブジャ', 'アフリカ', 45, [9.1, 7.5], 'fuel', '炭化水素'],
    ['lagos', 'ラゴス', 'アフリカ', 55, [6.5, 3.4], 'metal', '鋼材'],
  ]),
  country('za', '南アフリカ', '#d88dc9', 'アフリカ', 65_453_084, 489_083, [
    [
      'pretoria',
      'プレトリア',
      'アフリカ',
      50,
      [-25.7, 28.2],
      'metal',
      '希土類',
    ],
    [
      'cape-town',
      'ケープタウン',
      'アフリカ',
      50,
      [-33.9, 18.4],
      'food',
      '加工食品',
    ],
  ]),
  country('cn', '中国', '#ff7068', '中国', 1_412_914_089, 21_546_403, [
    ['beijing', '北京', '東アジア', 35, [39.9, 116.4], 'metal', '鋼材'],
    ['shanghai', '上海', '東アジア', 35, [31.2, 121.5], 'energy', '電子部品'],
    ['shenzhen', '深圳', '東アジア', 30, [22.5, 114.1], 'energy', '半導体'],
  ]),
  country('jp', '日本', '#ffafc6', '日本', 122_427_731, 4_341_986, [
    ['tokyo', '東京', '東アジア', 45, [35.7, 139.7], 'energy', 'ロボット'],
    ['osaka', '大阪', '東アジア', 30, [34.7, 135.5], 'water', '化学薬品'],
    ['nagoya', '名古屋', '東アジア', 25, [35.2, 136.9], 'metal', '精密機械'],
  ]),
  country('in', 'インド', '#ff904d', 'インド', 1_476_625_576, 4_060_207, [
    ['new-delhi', 'ニューデリー', '南アジア', 35, [28.6, 77.2], 'food', '繊維'],
    ['mumbai', 'ムンバイ', '南アジア', 35, [19.1, 72.9], 'energy', '医薬品'],
    [
      'bengaluru',
      'ベンガルール',
      '南アジア',
      30,
      [13, 77.6],
      'energy',
      '電子部品',
    ],
  ]),
  country('id', 'インドネシア', '#f37a56', '日本', 287_886_782, 1_479_954, [
    [
      'jakarta',
      'ジャカルタ',
      '東南アジア',
      60,
      [-6.2, 106.8],
      'fuel',
      '加工食品',
    ],
    [
      'surabaya',
      'スラバヤ',
      '東南アジア',
      40,
      [-7.3, 112.7],
      'metal',
      '船体部材',
    ],
  ]),
  country('vn', 'ベトナム', '#e5c744', '日本', 102_177_431, 542_130, [
    ['hanoi', 'ハノイ', '東南アジア', 45, [21, 105.8], 'food', '繊維'],
    [
      'ho-chi-minh',
      'ホーチミン',
      '東南アジア',
      55,
      [10.8, 106.7],
      'energy',
      '電子部品',
    ],
  ]),
  country('th', 'タイ', '#b293ee', '日本', 71_559_614, 599_115, [
    [
      'bangkok',
      'バンコク',
      '東南アジア',
      65,
      [13.8, 100.5],
      'food',
      '化学薬品',
    ],
    [
      'chiang-mai',
      'チェンマイ',
      '東南アジア',
      35,
      [18.8, 99],
      'food',
      '加工食品',
    ],
  ]),
  country('tr', 'トルコ', '#e85980', '中東', 87_926_082, 1_817_987, [
    ['ankara', 'アンカラ', '西アジア', 45, [39.9, 32.9], 'energy', '精密機械'],
    ['istanbul', 'イスタンブール', '欧州', 55, [41, 29], 'metal', '船体部材'],
  ]),
  country('sa', 'サウジアラビア', '#36c7a3', '中東', 35_165_787, 1_343_346, [
    ['riyadh', 'リヤド', '西アジア', 55, [24.7, 46.7], 'fuel', '炭化水素'],
    ['jeddah', 'ジッダ', '西アジア', 45, [21.5, 39.2], 'fuel', '樹脂'],
  ]),
  country('kr', '韓国', '#839df4', '日本', 51_600_388, 2_245_847, [
    ['seoul', 'ソウル', '東アジア', 65, [37.6, 127], 'energy', '電子部品'],
    ['busan', '釜山', '東アジア', 35, [35.2, 129.1], 'metal', '船体部材'],
  ]),
  country('de', 'ドイツ', '#ffe16e', 'ヨーロッパ', 83_644_258, 5_471_299, [
    ['berlin', 'ベルリン', '欧州', 35, [52.5, 13.4], 'metal', '精密機械'],
    ['munich', 'ミュンヘン', '欧州', 35, [48.1, 11.6], 'energy', 'ロボット'],
    ['hamburg', 'ハンブルク', '欧州', 30, [53.6, 10], 'metal', '船体部材'],
  ]),
  country('fr', 'フランス', '#628fff', 'ヨーロッパ', 66_746_401, 3_554_155, [
    ['paris', 'パリ', '欧州', 45, [48.9, 2.4], 'energy', '医薬品'],
    ['lyon', 'リヨン', '欧州', 30, [45.8, 4.8], 'water', '化学薬品'],
    ['toulouse', 'トゥールーズ', '欧州', 25, [43.6, 1.4], 'energy', '推進器'],
  ]),
  country('gb', 'イギリス', '#d47ef2', 'ヨーロッパ', 69_931_528, 4_268_446, [
    ['london', 'ロンドン', '欧州', 50, [51.5, -0.1], 'energy', '医薬品'],
    [
      'manchester',
      'マンチェスター',
      '欧州',
      30,
      [53.5, -2.2],
      'metal',
      '精密機械',
    ],
    ['edinburgh', 'エディンバラ', '欧州', 20, [56, -3.2], 'fuel', '化学薬品'],
  ]),
  country('ru', 'ロシア', '#9cb2ce', 'ロシア', 143_394_458, 2_861_156, [
    ['moscow', 'モスクワ', '欧州', 45, [55.8, 37.6], 'fuel', '樹脂'],
    [
      'saint-petersburg',
      'サンクトペテルブルク',
      '欧州',
      30,
      [59.9, 30.3],
      'metal',
      '船体部材',
    ],
    [
      'novosibirsk',
      'ノヴォシビルスク',
      '欧州',
      25,
      [55, 82.9],
      'metal',
      '精密機械',
    ],
  ]),
  country('it', 'イタリア', '#7decaa', 'ヨーロッパ', 58_926_166, 2_701_737, [
    ['rome', 'ローマ', '欧州', 50, [41.9, 12.5], 'food', '衣料品'],
    ['milan', 'ミラノ', '欧州', 50, [45.5, 9.2], 'metal', '精密機械'],
  ]),
  country('es', 'スペイン', '#f9a280', 'ヨーロッパ', 47_850_793, 2_085_276, [
    ['madrid', 'マドリード', '欧州', 55, [40.4, -3.7], 'food', '加工食品'],
    ['barcelona', 'バルセロナ', '欧州', 45, [41.4, 2.2], 'energy', '化学薬品'],
  ]),
  country(
    'au',
    'オーストラリア',
    '#77e6ea',
    'オセアニア',
    27_227_096,
    2_110_657,
    [
      [
        'canberra',
        'キャンベラ',
        'オセアニア',
        40,
        [-35.3, 149.1],
        'food',
        '加工食品',
      ],
      [
        'sydney',
        'シドニー',
        'オセアニア',
        60,
        [-33.9, 151.2],
        'metal',
        'アルミ合金',
      ],
    ],
  ),
]
