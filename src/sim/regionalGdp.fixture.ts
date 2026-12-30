import type { RegionId } from '../data/regions'

// IMF WEO NGDPD 2026, million current USD. See docs/history/regional-gdp127.md.
export const regionalGdp = {
  北アメリカ: 38_171_874,
  南アメリカ: 5_319_242,
  ヨーロッパ: 29_508_251,
  中東: 5_886_013,
  インド: 5_185_028,
  ロシア: 3_568_045,
  中国: 22_087_346,
  日本: 12_122_092,
  オセアニア: 2_434_165,
  アフリカ: 3_628_685,
} satisfies Record<RegionId, number>
export const coveredGdp = Object.values(regionalGdp).reduce((a, b) => a + b, 0)
