import { livingStandard } from '../sim/living'
import { START_DAY, resources } from '../sim/core'
import { regime } from '../sim/tariff'
import { services as serviceNames } from '../sim/services'
import type { Base, World } from '../sim/types'
import type { Save } from '../worker/types'
import {
  development,
  productSummary,
  regionalAgreements,
  type Entry,
  type Scope,
} from './accountData'
import { enterpriseLedger, laborMetrics, laborTotals } from './businessData'
import { percentPoints } from './credits'
import { buildingPlans } from './Factories'
import type { Section } from './navigation'

// A reading aid only. These bands pick the colour of a figure at the top of a
// page; nothing in the simulation looks at them.
export type Level = 'good' | 'warn' | 'bad'
export type Signal = {
  key: string
  label: string
  value: string
  level: Level
  band: string
}
type Key =
  | 'essential'
  | 'jobs'
  | 'poverty'
  | 'service'
  | 'scarce'
  | 'clinic'
  | 'covered'
  | 'plants'
  | 'loss'
  | 'upkeep'
  | 'stalled'
  | 'growth'
  | 'prices'
  | 'trade'
  | 'supply'
  | 'budget'
  | 'debt'
  | 'war'
  | 'embargo'
  | 'arms'
  | 'unrest'
  | 'isolated'
  | 'low'
  | 'empty'
  | 'births'
  | 'lost'
  | 'credit'
  | 'market'

const above = (v: number, good: number, warn: number): Level =>
  v >= good ? 'good' : v >= warn ? 'warn' : 'bad'

// Only figures that belong to the open page, and that its cards do not repeat.
// A key may name one part of a page. Pages without an entry have no strip.
const common: Record<string, Key[]> = {
  '経済/概況': ['growth', 'prices', 'trade'],
  '経済/投資・銀行': ['credit'],
  '経済/雇用': ['jobs'],
  '経済/家計': ['poverty'],
  サービス: ['service', 'scarce'],
  '医療・健康/医療': ['clinic'],
  '医療・健康/医療保険・技術': ['covered'],
  '施設/施設一覧': ['plants', 'loss'],
  '施設/設備': ['upkeep'],
  '施設/建設計画': ['stalled'],
  資源: ['essential', 'low', 'empty'],
  '基本情報/人口': ['births'],
}
const pages: Partial<Record<Section, Record<string, Key[]>>> = {
  世界統計: {
    ...common,
    '全体像/概況': ['growth', 'prices', 'war'],
    '生産・貿易': ['growth', 'prices'],
    '雇用・賃金/雇用': ['jobs'],
    '雇用・賃金/家計': ['poverty'],
    '紛争・独立': ['war'],
  },
  国別統計: {
    ...common,
    '基本情報/概況': ['growth', 'prices', 'budget', 'war'],
    領土: ['unrest', 'isolated'],
    外交: ['war', 'embargo'],
    軍事: ['war', 'arms'],
    財政: ['budget', 'debt'],
    '貿易・関税/収支': ['trade'],
    '貿易・関税/供給契約': ['supply'],
    '技術/研究状況': ['lost'],
  },
  天体統計: {
    ...common,
    基本情報: ['growth', 'prices', 'unrest'],
    拠点: ['unrest', 'isolated'],
    '市場/相場': ['market'],
    '貿易/収支': ['trade'],
    '貿易/供給契約': ['supply'],
  },
  拠点別統計: {
    ...common,
    '基本情報/概況': ['growth', 'unrest'],
    '基本情報/生活維持': ['essential'],
    '貿易/収支': ['trade'],
    '貿易/供給契約': ['supply'],
  },
}

type Subject = {
  save: Save
  section: Section
  page: string
  part?: string
  id: string
  bases: Base[]
  averaged: boolean
}
function growthOf({ save, section, id, bases, averaged }: Subject) {
  const w = save.world
  const scope: Scope =
    section === '国別統計'
      ? 'nation'
      : section === '拠点別統計'
        ? 'base'
        : 'body'
  if (section === '世界統計') return
  const row: Entry = {
    id,
    name: '',
    bases,
    population: 0,
    ledger:
      scope === 'nation'
        ? w.factions[id]?.accounts
        : scope === 'base'
          ? w.bases[id]?.accounts
          : w.bodyAccounts?.[id],
  }
  const report = development(save, scope, row, averaged, 2)
  return {
    growth: report.growth,
    inflation: report.inflation,
    ledger: row.ledger,
  }
}

export function briefing(
  subject: Subject,
  world?: { growth: number | null; inflation: number | null },
): Signal[] {
  const { save, section, page, part, id, bases } = subject
  const w: World = save.world
  const table = pages[section]
  const keys = table?.[page + '/' + part] ?? table?.[page]
  if (!keys) return []
  const live = bases.filter((b) => b.status !== 'abandoned')
  const home = live.filter((b) => !b.unmanned && b.population > 0)
  const closed = w.accountsDay != null && w.accountsDay > START_DAY
  const f = section === '国別統計' ? w.factions[id] : undefined
  const has = (...list: Key[]) => list.some((key) => keys.includes(key))
  const macro = has('growth', 'prices', 'trade') ? growthOf(subject) : undefined
  const points = (v?: number | null) => (v == null ? null : v * 100)
  const growth = world ? world.growth : points(macro?.growth)
  const inflation = world ? world.inflation : points(macro?.inflation)
  const goods = has('low', 'empty') && closed ? productSummary(live).items : []
  const sum = (get: (b: Base) => number) => live.reduce((n, b) => n + get(b), 0)
  const signed = (v: number) => (v >= 0.005 ? '+' : '') + percentPoints(v)
  const share = (n: number) => percentPoints(100 * n)
  const services = has('service', 'scarce')
    ? serviceNames.map((name) => {
        const m = (key: 'need' | 'served') =>
          sum((b) => (b.population ? (b.serviceMarket?.[name]?.[key] ?? 0) : 0))
        return { name, need: m('need'), served: m('served') }
      })
    : []

  // A figure without a record is left out; a blank is not good news.
  const read = (key: Key): Omit<Signal, 'key'> | undefined => {
    const make = (
      label: string,
      value: string,
      level: Level,
      band: string,
    ) => ({
      label,
      value,
      level,
      band,
    })
    const none = (
      label: string,
      count: number,
      unit: string,
      few: number,
      band: string,
    ) =>
      make(
        label,
        count ? count + unit : 'なし',
        count === 0 ? 'good' : count <= few ? 'warn' : 'bad',
        band,
      )
    switch (key) {
      case 'essential': {
        const v = livingStandard(live)
        return (
          v &&
          make(
            '水・食料・電力の充足',
            share(v.essential),
            above(v.essential, 0.98, 0.9),
            '緑は98%以上、赤は90%未満',
          )
        )
      }
      case 'jobs': {
        const total = home.length ? laborTotals(live) : undefined
        const rate = total && laborMetrics(total).unemployment
        return rate == null
          ? undefined
          : make(
              '失業率',
              percentPoints(rate),
              above(-rate, -6, -12),
              '緑は6%以下、赤は12%超',
            )
      }
      case 'poverty': {
        let people = 0,
          poor = 0
        for (const b of home)
          for (const g of b.households?.groups ?? []) {
            people += g.population
            poor += g.population * b.households!.poverty
          }
        return people
          ? make(
              '貧困率',
              share(poor / people),
              above(-poor / people, -0.1, -0.25),
              '緑は10%以下、赤は25%超',
            )
          : undefined
      }
      case 'service': {
        const need = services.reduce((n, s) => n + s.need, 0)
        const served = services.reduce((n, s) => n + s.served, 0) / need
        return need
          ? make(
              '充足率',
              share(served),
              above(served, 0.8, 0.5),
              '緑は80%以上、赤は50%未満',
            )
          : undefined
      }
      case 'scarce': {
        const worst = services
          .filter((s) => s.need > 0)
          .sort((a, b) => a.served / a.need - b.served / b.need)[0]
        if (!worst) return
        const rate = worst.served / worst.need
        return make(
          '最も不足する分野',
          worst.name + ' ' + share(rate),
          above(rate, 0.8, 0.5),
          '緑は充足率80%以上、赤は50%未満',
        )
      }
      case 'clinic': {
        const need = sum((b) => b.serviceMarket?.医療?.need ?? 0)
        const rate = sum((b) => b.serviceMarket?.医療?.capacity ?? 0) / need
        return need
          ? make(
              '医療の供給能力 / 必要量',
              share(rate),
              above(rate, 1, 0.8),
              '緑は100%以上、赤は80%未満',
            )
          : undefined
      }
      case 'covered': {
        const people = sum((b) => (b.insurance ? b.population : 0))
        const rate =
          sum((b) => (b.insurance?.coverage ?? 0) * b.population) / people
        return people
          ? make(
              '保障対象率',
              share(rate),
              above(rate, 0.8, 0.5),
              '緑は80%以上、赤は50%未満',
            )
          : undefined
      }
      case 'plants':
      case 'loss': {
        const open = enterpriseLedger(w, live).rows.filter(
          (row) => row.state !== '閉鎖',
        )
        if (!open.some((row) => row.entry)) return
        const count = open.filter((row) =>
          key === 'plants'
            ? row.state === '稼働'
            : (row.entry?.profit ?? 0) < 0,
        ).length
        const rate = count / open.length
        return key === 'plants'
          ? make(
              '通常稼働の施設',
              count + ' / ' + open.length + '件',
              above(rate, 0.7, 0.4),
              '緑は7割以上、赤は4割未満',
            )
          : make(
              '赤字の施設',
              count + ' / ' + open.length + '件',
              above(-rate, -0.2, -0.5),
              '緑は2割以下、赤は5割超',
            )
      }
      case 'upkeep': {
        const paid = live.flatMap((b) => b.maintenancePaid ?? [])
        if (!paid.length) return
        const short = paid.filter((v) => v < 0.999).length
        return make(
          '維持費が不足する拠点',
          short + ' / ' + paid.length + '拠点',
          above(-short / paid.length, 0, -0.2),
          '緑は0、赤は2割超',
        )
      }
      case 'stalled': {
        const plans = buildingPlans(w, live)
        const all = plans.length,
          late = plans.filter((p) => p.delay).length
        return all
          ? make(
              '中断中の工事',
              late + ' / ' + all + '件',
              above(-late / all, 0, -0.3),
              '緑は0、赤は3割超',
            )
          : undefined
      }
      case 'growth':
        return growth == null
          ? undefined
          : make(
              '実質成長率（前年比）',
              signed(growth),
              above(growth, 0, -5),
              '緑は0%以上、赤は−5%未満',
            )
      case 'prices':
        return inflation == null
          ? undefined
          : make(
              'インフレ率（前年比）',
              signed(inflation),
              above(-Math.abs(inflation), -4, -10),
              '緑は±4%以内、赤は±10%超',
            )
      case 'trade': {
        const a = macro?.ledger
        if (!a || !closed || !(a.gdp > 0)) return
        const rate = (100 * (a.exports - a.imports)) / a.gdp
        return make(
          '貿易収支の対GDP比',
          signed(rate),
          above(rate, -2, -8),
          '緑は−2%以上、赤は−8%未満',
        )
      }
      case 'supply': {
        const scope =
          section === '国別統計'
            ? 'nation'
            : section === '拠点別統計'
              ? 'base'
              : 'body'
        let ordered = 0,
          delivered = 0
        for (const [, a] of regionalAgreements(w, scope, id)) {
          if (a.state === '終了') continue
          ordered += a.ordered - a.inTransit
          delivered += a.delivered
        }
        const rate = delivered / ordered
        return ordered > 0
          ? make(
              '納入率（輸送中を除く）',
              share(Math.min(1, rate)),
              above(rate, 0.9, 0.7),
              '緑は90%以上、赤は70%未満',
            )
          : undefined
      }
      case 'budget':
      case 'debt': {
        const budget = f?.budget,
          gdp = f?.accounts?.gdp
        if (!budget || !gdp || !(gdp > 0)) return
        if (key === 'debt') {
          const rate = (100 * budget.debt) / gdp
          return make(
            '政府債務の対GDP比',
            percentPoints(rate),
            above(-rate, -100, -200),
            '緑は100%以下、赤は200%超',
          )
        }
        const rate = (100 * budget.balance) / gdp
        return make(
          '財政収支の対GDP比',
          signed(rate),
          above(rate, -3, -8),
          '緑は−3%以上、赤は−8%未満',
        )
      }
      case 'war': {
        const wars = f
          ? w.wars.filter((x) => x.attacker === f.id || x.defender === f.id)
          : w.wars
        return none(
          f ? '戦争' : '進行中の戦争',
          wars.length,
          '件',
          0,
          '交戦中は赤',
        )
      }
      case 'embargo': {
        const count = Object.values(w.factions).filter(
          (o) =>
            f &&
            o !== f &&
            !o.mergedInto &&
            regime(w, o.id, f.id) === '全面禁輸',
        ).length
        return none('全面禁輸', count, 'か国', 1, '緑はなし、赤は2か国以上')
      }
      case 'arms': {
        const total = (key: 'stock' | 'target') =>
          sum((b) => (b.plant?.[key][37] ?? 0) + (b.plant?.[key][38] ?? 0))
        const target = total('target')
        const rate = total('stock') / target
        return target
          ? make(
              '軍需備蓄の目標比',
              share(rate),
              above(rate, 0.8, 0.4),
              '緑は80%以上、赤は40%未満',
            )
          : undefined
      }
      case 'unrest': {
        if (!home.length) return
        // Tourism stops at 45, exports and construction at 65.
        const worst = Math.max(...home.map((b) => b.unrest))
        return make(
          home.length > 1 ? '不満の最大値' : '不満',
          Math.round(worst) + ' / 100',
          worst < 45 ? 'good' : worst < 65 ? 'warn' : 'bad',
          '緑は45未満、赤は65以上',
        )
      }
      case 'isolated': {
        const count = live.filter(
          (b) =>
            b.blockade || b.status === 'declining' || b.status === 'evacuating',
        ).length
        return none(
          '封鎖・衰退中の拠点',
          count,
          '拠点',
          1,
          '緑はなし、赤は2拠点以上',
        )
      }
      case 'low':
      case 'empty': {
        const used = goods.filter((p) => p.used > 0)
        if (!used.length) return
        const count = used.filter((p) =>
          key === 'empty'
            ? !(p.stock > 0)
            : p.stock > 0 && (30 * p.stock) / p.used < 30,
        ).length
        return key === 'empty'
          ? none('在庫切れの品目', count, '品目', 2, '緑はなし、赤は3品目以上')
          : none(
              '在庫が30日未満の品目',
              count,
              '品目',
              5,
              '緑はなし、赤は6品目以上',
            )
      }
      case 'births': {
        const flow = [0, 0, 0, 0]
        let people = 0,
          periods = 0
        for (const b of home) {
          const d = b.demography
          if (!d) continue
          people += b.population
          periods = Math.max(periods, d.recent.length)
          for (let i = 0; i < 4; i++) flow[i] += d.trend[i] ?? 0
        }
        if (!people || !periods) return
        const rate =
          ((flow[0] - flow[1] - flow[2] - flow[3]) * 1000 * 365.25) /
          (people * periods * 30)
        return make(
          '自然増減率（年率）',
          (rate >= 0.05 ? '+' : '') + rate.toFixed(1) + '‰',
          above(rate, 0, -5),
          '緑は0‰以上、赤は−5‰未満',
        )
      }
      case 'lost': {
        if (!f?.knowledge) return
        const risk = Math.floor(((f.knowledge.shortfall ?? 0) / 180) * 100)
        return make(
          '技術の失伝リスク',
          risk + '%',
          above(-risk, 0, -50),
          '緑は0%、赤は50%超',
        )
      }
      case 'credit':
        return (
          f?.bank &&
          make(
            '銀行融資',
            f.bank.crisis ? '信用収縮中' : '通常',
            f.bank.crisis ? 'bad' : 'good',
            '新規融資の停止中は赤',
          )
        )
      case 'market': {
        const m = w.markets?.[id]
        if (!m) return
        const short = resources.filter((r) => m.supply[r] < m.demand[r]).length
        return none(
          '供給が需要を下回る品目',
          short,
          '品目',
          1,
          '緑はなし、赤は2品目以上',
        )
      }
    }
  }
  return keys.flatMap((key) => {
    const row = read(key)
    return row ? { key, ...row } : []
  })
}
