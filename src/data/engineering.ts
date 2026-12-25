export const projects = {
  dome: {
    name: '加圧ドーム',
    months: 12,
    max: 3,
    evidence: '開発中',
    source: 'NASA · CHAPEA',
    url: 'https://www.nasa.gov/humans-in-space/chapea/',
  },
  local: {
    name: '局所環境制御',
    months: 36,
    max: 4,
    evidence: '構想',
    source: 'Wordsworth et al. 2019',
    url: 'https://doi.org/10.1038/s41550-019-0813-0',
  },
  global: {
    name: '広域環境改変',
    months: 144,
    max: 12,
    evidence: 'SF仮説',
    source: 'Jakosky & Edwards 2018（制約）',
    url: 'https://doi.org/10.1038/s41550-018-0529-6',
  },
  orbit: {
    name: '軌道発電群',
    months: 60,
    max: 6,
    evidence: '構想',
    source: 'ESA · SOLARIS',
    url: 'https://www.esa.int/Enabling_Support/Space_Engineering_Technology/SOLARIS',
  },
  ring: {
    name: '巨大回転居住区',
    months: 120,
    max: 8,
    evidence: '構想',
    source: 'NASA SP-413',
    url: 'https://ntrs.nasa.gov/citations/19780014162',
  },
  swarm: {
    name: 'ダイソン・スウォーム',
    months: 360,
    max: 24,
    evidence: 'SF仮説',
    source: 'Dyson 1960',
    url: 'https://doi.org/10.1126/science.131.3414.1667',
  },
} as const
export type Project = keyof typeof projects
export const phases = Object.keys(projects) as Project[]
export const materials = [
  '',
  '標準放熱板',
  '耐熱合金',
  '軽量合金・高放射塗装',
  '超伝導送電・極低温冷却',
]

export const energyEvidence = [
  {
    name: '太陽電池',
    evidence: '実証済み',
    url: 'https://www.nasa.gov/smallsat-institute/sst-soa/power/',
  },
  {
    name: '再生型燃料電池',
    evidence: '実証済み',
    url: 'https://www.nasa.gov/smallsat-institute/sst-soa/power/',
  },
  {
    name: '小型原子炉',
    evidence: '開発中',
    url: 'https://www.nasa.gov/space-technology-mission-directorate/tdm/fission-surface-power/',
  },
  {
    name: '高速増殖炉',
    evidence: '構想',
    url: 'https://www.iaea.org/topics/fast-reactors',
  },
  { name: '核融合発電', evidence: 'SF仮説', url: 'https://www.iter.org/' },
] as const
