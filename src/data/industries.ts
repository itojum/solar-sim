export const industryNames = [
  '農業・食料',
  '採鉱',
  '水道・電力',
  '製造',
  '建設・住宅',
  '商業・生活支援',
  '情報通信',
  '医療・介護・保育',
  '教育・研究',
  '金融・保険',
  '旅客・観光',
  '公共・その他',
]

// National account sector indices in service and product order.
export const serviceIndustry = [7, 7, 7, 8, 6, 5, 10, 9]
export const productIndustry = Array.from({ length: 40 }, (_, i) =>
  i === 3
    ? 0
    : i === 1 || (i >= 7 && i <= 13)
      ? 1
      : i < 7 || i === 14
        ? 2
        : i === 33 || i === 17
          ? 4
          : 3,
)
