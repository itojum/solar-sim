import type { Tech } from '../sim/types'
import {
  efficiencyEra,
  efficiencyLabel,
  matchingEfficiency,
  maxEfficiency,
} from './efficiency'
type Branch = {
  needs: Tech[]
  effect: string
  levels: string[]
}
export const tree: Record<Tech, Branch> = {
  propulsion: {
    needs: ['energy', 'shipbuilding'],
    effect: '航行可能なΔvが増え、必要燃料が減少',
    levels: [
      '化学ロケット',
      '核熱推進',
      '高温核熱推進',
      '核パルス推進',
      '核融合推進',
    ],
  },
  life: {
    needs: ['energy'],
    effect: '低温・高放射線環境での居住と船内の再利用',
    levels: [
      '開放型生命維持',
      '水再生',
      '酸素再生',
      '閉鎖型生態系',
      '循環型居住区',
    ],
  },
  mining: {
    needs: ['automation'],
    effect: '採掘能力の向上と厳しい環境での資源開発',
    levels: ['露天採掘', '氷床掘削', '真空精錬', '遠隔採鉱', '自律採鉱群'],
  },
  weapons: {
    needs: ['navigation', 'energy'],
    effect: '艦隊の戦力を強化',
    levels: [
      '誘導弾',
      '迎撃ドローン',
      '電磁加速砲',
      '指向性レーザー',
      '分散防衛網',
    ],
  },
  terraform: {
    needs: ['life', 'mining'],
    effect: '高圧・低温の天体での拠点建設に対応',
    levels: [
      '断熱構造',
      '加圧ドーム',
      '地下都市',
      '広域熱制御',
      '局所気候制御',
    ],
  },
  energy: {
    needs: ['mining'],
    effect:
      '電力生産と船舶の効率を改善。造船技術と組み合わせ貨物船に電気推進を解禁',
    levels: [
      '太陽電池',
      '再生型燃料電池',
      '小型原子炉',
      '高速増殖炉',
      '核融合発電',
    ],
  },
  automation: {
    needs: ['navigation'],
    effect: '少ない人員での操業、生産能力の向上、建設と保守の負担軽減',
    levels: Array.from({ length: maxEfficiency }, (_, i) =>
      efficiencyLabel(i + 1),
    ),
  },
  medicine: {
    needs: ['life'],
    effect:
      '予防医学で公衆衛生が向上。医療設備の更新で治療・効率・環境適応・老化抑制が向上',
    levels: ['救急医療', '遠隔診断', '放射線医療', '低重力医療', '再生医療'],
  },
  shipbuilding: {
    needs: ['automation', 'mining'],
    effect: '建造資材と船体質量を削減',
    levels: ['地上組立', '規格化船体', '軌道上組立', '現地製造', '自動造船所'],
  },
  navigation: {
    needs: ['energy'],
    effect: '軌道修正に使う燃料と遭難の危険を削減',
    levels: ['地上追跡', '光学航法', '自律誘導', 'パルサー航法', '分散測位網'],
  },
}

// Each row records the three prerequisite study units of one industrial design.
// The first character assigns the discipline. Costs are in normalized lab months.
const studies: Record<Tech, string[]> = {
  propulsion: [
    '生耐熱被覆 生水素貯蔵 軍推進系冗長化',
    '生超高温複合材 生耐熱ノズル 軍推力制御',
    '軍衝撃緩衝 軍パルス制御 社軌道安全基準',
    '生磁気閉じ込め 生プラズマノズル 軍深宇宙運用',
  ],
  life: [
    '生凝縮水回収 生膜ろ過 社水質管理',
    '生二酸化炭素分離 生水電解 社船内環境管理',
    '社生態系管理 生人工光栽培 社作物多様性',
    '生有機物再資源化 社食料備蓄制度 社居住区衛生',
  ],
  mining: [
    '生氷床測量 生低温掘削 社採掘権管理',
    '生太陽集熱 生真空蒸留 生鉱石選別',
    '軍遠隔監視 生耐塵関節 社危険作業資格',
    '生鉱脈推定 軍自律探査 社無人工区管理',
  ],
  weapons: [
    '軍航路監視 軍目標識別 軍護衛戦術',
    '軍射撃管制 生蓄電素子 軍拠点防衛',
    '軍光学追尾 軍熱管理 軍補給ドクトリン',
    '軍統合警戒 軍分散指揮 社共同防衛条約',
  ],
  terraform: [
    '生気密接合 社建築基準 社避難計画',
    '生地下掘削 社防災都市計画 軍地下シェルター',
    '生高効率放熱 生熱輸送 社地域熱供給',
    '生水循環制御 社気候観測網 社環境評価',
  ],
  energy: [
    '生太陽電気推進 生高圧タンク 社電力市場',
    '生放射線遮蔽 軍原子力電気推進 社原子力安全審査',
    '生液体金属冷却 生大出力プラズマ推進 社長期廃棄物管理',
    '生高温超伝導 生核融合電気推進 社広域電力網',
  ],
  automation: [
    '生遠隔操作 社高等教育 社専門資格',
    '生精密位置決め 生機械視覚 社職業転換教育',
    '軍故障診断 生保全ロボット 社予防保全規格',
    '生適応制御 社省人化監査 社生涯教育',
    '生工程自己診断 生群ロボット協調 社遠隔就労制度',
    '生自律段取り替え 生需要連動操業 社無人操業免許',
    '生設備自己修復 生自律工程設計 社技能継承記録',
    '生工場自己拡張 生完全資源循環 社自律企業監督',
    '生自己複製設備 生分子組立 社労働時間再設計',
  ],
  medicine: [
    '社遠隔診療網 社医療資格認証 軍救難医療',
    '社被ばく履歴管理 社宇宙労働衛生 軍宇宙線警報',
    '社骨量管理 社運動処方 生人工臓器',
    '社細胞若返り 社老化抑制 社医療保障',
  ],
  shipbuilding: [
    '生標準接合部 生軽量隔壁 社船級認証',
    '生軌道溶接 軍自動会合 生軌道造船所',
    '生現地合金加工 社設計ライセンス 軍前進整備',
    '生無人ドック 生船体検査 社船舶保険',
  ],
  navigation: [
    '軍星図照合 軍視線測定 社軌道情報共有',
    '軍慣性航法 生軌道推定 軍自動回避',
    '軍精密時計 軍深宇宙測位 社時刻標準',
    '軍協調航法 軍予備測位 社共同管制',
  ],
}
// Two additional prerequisites for each generation. Prefix denotes track.
// Persisted IDs 0,1,2,3 belong to the original three studies and the design.
const additions: Record<Tech, string[]> = {
  propulsion: [
    '生極低温流体移送 生炉心耐久試験',
    '生高温水素流路 生傾斜機能材料',
    '生高繰返し耐疲労材 社深宇宙運航規約',
    '生磁気ノズル冷却 生炉壁交換機構',
  ],
  life: [
    '生凝縮器防汚処理 社飲用水検査',
    '生微量ガス除去 生酸素分圧制御',
    '生根圏水分制御 社栄養収支評価',
    '生資源循環計測 社居住環境認証',
  ],
  mining: [
    '生氷レーダー探査 生揮発分捕集',
    '生真空誘導炉 生低重力選鉱',
    '生遠隔掘削制御 社設備遠隔検査',
    '生分散採掘計画 生移動式精錬所',
  ],
  weapons: [
    '軍軌道物体識別 軍船団防護',
    '軍被害局限設計 軍防護隔壁',
    '軍監視網の冗長化 軍補給路防護',
    '軍分散警戒網 軍共同救難調整',
  ],
  terraform: [
    '生差圧管理 生区画気密診断',
    '生地下空洞測量 生地中熱交換',
    '生放射収支観測 生季節間蓄熱',
    '生大気散逸推定 社惑星環境監査',
  ],
  energy: [
    '生燃料電池触媒 生余剰電力貯蔵',
    '生熱電変換 生受動排熱',
    '生高温熱交換器 社遠隔炉保守',
    '生超伝導電磁石 生高熱流束材料',
  ],
  automation: [
    '生力覚遠隔操作 生作業空間地図',
    '生組立誤差補正 生協働ロボット',
    '生設備状態推定 生交換部品自動搬送',
    '生無人品質検査 社自律設備責任制度',
    '生触覚把持学習 軍制御系防護',
    '生工程間自動物流 軍供給網冗長化',
    '生微細欠陥修復 生自律保全計画',
    '生無人試作検証 軍自律系監視',
    '生原子精度計測 社所得分配制度',
  ],
  medicine: [
    '社予防医学 社AI診断支援',
    '社線量計校正 社個別化医療',
    '社低重力リハビリ 社遺伝子治療',
    '社再生医療品質管理 社長期予後追跡',
  ],
  shipbuilding: [
    '生共通電力バス 生交換式機器架台',
    '生微小重力接合検査 生軌道上資材搬送',
    '生船体余寿命評価 生標準改装キット',
    '生自動艤装 生船体自律点検',
  ],
  navigation: [
    '軍恒星センサー校正 軍姿勢誤差推定',
    '軍複合測位 生航路混雑予測',
    '軍パルサー測位 社天体暦配信',
    '軍編隊時刻同期 社惑星間交通調整',
  ],
}
// Final validation before the design. Legacy node IDs remain unchanged.
const validation: Record<Tech, string[]> = {
  propulsion: [
    '生炉心流動試験',
    '生燃料要素熱疲労試験',
    '軍緩衝板耐久試験',
    '生プラズマ安定性試験',
  ],
  life: [
    '生再生水の微量汚染検査',
    '生酸素純度監視',
    '生閉鎖系物質収支',
    '社長期隔離衛生試験',
  ],
  mining: [
    '生氷床試料の低温保管',
    '生真空炉の熱収支',
    '生遠隔機械の遅延補償',
    '生採鉱群の経路調停',
  ],
  weapons: [
    '軍識別信号の相互運用',
    '軍電源負荷試験',
    '軍光学系の熱変形補正',
    '軍防衛網の通信途絶訓練',
  ],
  terraform: [
    '生加圧区画の漏洩検査',
    '生地下空洞の安定性評価',
    '生放熱面の耐久試験',
    '社気候介入の影響評価',
  ],
  energy: [
    '生燃料電池の繰返し試験',
    '生停止時の崩壊熱除去',
    '生冷却材の腐食監視',
    '生炉壁の中性子損傷評価',
  ],
  automation: [
    '生非常停止試験',
    '生協働作業の安全検証',
    '生故障予測の精度評価',
    '生無人工程の異常検知',
    '生触覚センサー校正',
    '生物流停止時の復旧試験',
    '生自己修復の品質保証',
    '生自律工程の再現性検証',
    '社自己複製の安全監査',
  ],
  medicine: [
    '社遠隔診療の臨床評価',
    '社放射線防護の追跡調査',
    '社重力変化への適応試験',
    '社再生組織の安全性評価',
  ],
  shipbuilding: [
    '生接合部の振動試験',
    '生軌道上船体の気密検査',
    '生現地材の破壊試験',
    '生無人造船の完成検査',
  ],
  navigation: [
    '軍光学機器の視野評価',
    '軍誘導系の故障時運用',
    '軍測位誤差の長期補正',
    '軍分散測位の整合性検証',
  ],
}
export const designStep = 6
export const stepsPerTier = designStep + 1
export const trainingThresholds = [3, 4, 11, 25]
export const tracks = ['生産', '軍事', '社会'] as const
export type Track = (typeof tracks)[number]
export const eras = [
  '宇宙開発',
  '惑星開拓',
  '惑星間産業',
  '太陽系文明',
  '恒星文明黎明',
]
export type Node = {
  id: string
  title: string
  field: Tech
  tier: number
  // Generation 1 to 5 in which the study belongs, equal to the tier except
  // for efficiency, whose ten levels are spread over the five generations.
  era: number
  step: number
  track: Track
  parents: string[]
  cost: number
}
export const keyOf = (t: Tech, tier: number, step = designStep) =>
  t + '-' + tier + '-' + [0, 1, 2, 4, 5, 6, 3][step]
export const maxLevel = (t: Tech) => tree[t].levels.length
export const eraOf = (t: Tech, level: number) =>
  t === 'automation' ? efficiencyEra[level] : level
// Level of a field that matches generation 1 to 5 of the others.
export const levelIn = (t: Tech, era: number) =>
  t === 'automation' ? matchingEfficiency[era] : era
// Lab months of one study, before the surcharge of its generation.
const efficiencyCost = [0, 0, 3.5, 4.5, 7, 9.5, 12, 15, 20, 25, 31]
export const catalog: Record<string, Node> = {}
export const paths = {} as Record<Tech, Node[]>
for (const t of Object.keys(tree) as Tech[]) {
  const path: Node[] = []
  paths[t] = path
  const field: Track =
    t === 'weapons' || t === 'navigation'
      ? '軍事'
      : t === 'life' || t === 'medicine' || t === 'terraform'
        ? '社会'
        : '生産'
  for (let level = 1; level <= maxLevel(t); level++) {
    const units =
      level === 1
        ? []
        : [studies, additions, validation].flatMap((group) =>
            group[t][level - 2].split(' '),
          )
    if (level > 1 && units.length !== designStep)
      throw Error('研究定義の欠落 ' + t)
    for (let k = level === 1 ? designStep : 0; k < stepsPerTier; k++) {
      const id = keyOf(t, level, k)
      const parents =
        level === 1
          ? []
          : k
            ? [keyOf(t, level, k - 1)]
            : [
                keyOf(t, level - 1),
                ...tree[t].needs.map((x) =>
                  keyOf(x, levelIn(x, eraOf(t, level) - 1)),
                ),
              ]
      const node: Node = {
        id,
        title: k === designStep ? tree[t].levels[level - 1] : units[k].slice(1),
        field: t,
        tier: level,
        era: eraOf(t, level),
        step: k,
        track:
          k === designStep
            ? field
            : tracks.find((a) => a.startsWith(units[k][0]))!,
        parents,
        cost:
          level === 1
            ? 0
            : t === 'automation'
              ? efficiencyCost[level] * (k === designStep ? 1.5 : 1)
              : (level - 1) * (k === designStep ? 6 : 4),
      }
      catalog[id] = node
      path.push(node)
    }
  }
}
export const nodes = Object.values(catalog)
export const totalStudies = nodes.length - Object.keys(tree).length
export const successors: Record<string, Node[]> = {}
for (const n of nodes) {
  if (!n.title || !n.track || n.cost < 0) throw Error(n.id)
  for (const p of n.parents) {
    const parent = catalog[p]
    if (
      !parent ||
      parent.era * stepsPerTier + parent.step >=
        n.era * stepsPerTier + n.step + (p.startsWith(n.field) ? 99 : 0)
    )
      throw Error('不正な前提 ' + p)
    ;(successors[p] ??= []).push(n)
  }
}
