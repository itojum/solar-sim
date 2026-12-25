// National character. Each value runs from 0 to 100 between two opposed
// traits. Neither side is better: both open options and close others.
export const axes = {
  expansion: {
    low: '定住',
    high: '拡張',
    lowText: '今ある土地を守り、整える。開拓を急がない。',
    highText: '新しい土地へ進出し、拠点と設備を増やす。',
  },
  trade: {
    low: '保護',
    high: '交易',
    lowText: '国内の産業を守り、輸入に高い関税をかける。',
    highText: '市場を開き、他国との取引で豊かになろうとする。',
  },
  military: {
    low: '平和',
    high: '軍事',
    lowText: '武力を遠ざけ、国防費を民生に回す。',
    highText: '武力を国の柱とし、国防を優先する。',
  },
  autonomy: {
    low: '協調',
    high: '自治',
    lowText: '他国や同盟と歩調を合わせ、統合を受け入れやすい。',
    highText: '自国のことは自国で決める。従属や合併を拒む。',
  },
  welfare: {
    low: '自己責任',
    high: '福祉',
    lowText: '暮らしは個人の責任と考え、税も給付も小さくする。',
    highText: '困った人を社会全体で支え、給付と医療保険を厚くする。',
  },
  science: {
    low: '伝統',
    high: '科学',
    lowText: '受け継いだやり方を重んじ、研究を急がない。',
    highText: '未知の解明に価値を置き、研究に多く投じる。',
  },
  caution: {
    low: '挑戦',
    high: '慎重',
    lowText: '借金や賭けを恐れず、今の機会に投じる。',
    highText: '蓄えを重んじ、借金を避ける。',
  },
  control: {
    low: '自由',
    high: '統制',
    lowText: '個人の権利を重んじ、権力を分けて選挙や議会で決める。',
    highText: '秩序を重んじ、少数の指導部に権力を集める。',
  },
} as const
export type Axis = keyof typeof axes
export const axisKeys = Object.keys(axes) as Axis[]
