import { livingStandard } from '../sim/living'
import { START_DAY } from '../sim/core'
import type { Base, World } from '../sim/types'
import type { Save } from '../worker/types'
import { development, type Entry, type Scope } from './accountData'
import { laborMetrics, laborTotals } from './businessData'
import { creditAmount, percentPoints } from './credits'
import type { Section } from './navigation'

// A reading aid only. These bands decide a colour and a word at the top of a
// page; nothing in the simulation looks at them.
export type Level = 'good' | 'warn' | 'bad'
export type Signal = {
  key: Key
  label: string
  value: string
  level?: Level
  band: string
}
export type Key =
  | 'living'
  | 'jobs'
  | 'essential'
  | 'service'
  | 'medical'
  | 'plants'
  | 'growth'
  | 'prices'
  | 'trade'
  | 'budget'
  | 'debt'
  | 'war'

const above = (v: number, good: number, warn: number): Level =>
  v >= good ? 'good' : v >= warn ? 'warn' : 'bad'

const pages: Partial<Record<Section, Record<string, Key[]>>> = {
  世界統計: {
    全体像: ['living', 'jobs', 'growth', 'prices', 'war'],
    '生産・貿易': ['growth', 'prices', 'plants'],
    '雇用・賃金': ['jobs', 'living'],
    サービス: ['service', 'living'],
    '医療・健康': ['medical', 'living'],
    '技術・軍事': ['war'],
    '紛争・独立': ['war'],
  },
  国別統計: {
    基本情報: ['living', 'jobs', 'growth', 'prices', 'budget', 'war'],
    領土: ['living', 'essential'],
    外交: ['war', 'trade'],
    軍事: ['war', 'budget'],
    施設: ['plants', 'jobs'],
    サービス: ['service', 'living'],
    '医療・健康': ['medical', 'living'],
    資源: ['essential', 'prices'],
    経済: ['growth', 'prices', 'jobs', 'trade'],
    財政: ['budget', 'debt'],
    '貿易・関税': ['trade'],
    天体別: ['living', 'essential'],
  },
  天体統計: {
    基本情報: ['living', 'jobs', 'growth', 'prices'],
    拠点: ['living', 'essential'],
    施設: ['plants', 'jobs'],
    サービス: ['service', 'living'],
    '医療・健康': ['medical', 'living'],
    資源: ['essential', 'prices'],
    経済: ['growth', 'prices', 'jobs', 'trade'],
    貿易: ['trade'],
    国別: ['living', 'essential'],
  },
  拠点別統計: {
    基本情報: ['living', 'essential', 'jobs', 'growth'],
    施設: ['plants', 'jobs'],
    サービス: ['service', 'living'],
    '医療・健康': ['medical', 'living'],
    資源: ['essential', 'prices'],
    経済: ['growth', 'prices', 'jobs', 'trade'],
    貿易: ['trade'],
  },
}

type Subject = {
  save: Save
  section: Section
  page: string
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
  const { save, section, page, id, bases } = subject
  const w: World = save.world
  const keys = pages[section]?.[page]
  if (!keys) return []
  const live = bases.filter((b) => b.status !== 'abandoned')
  const home = live.some((b) => !b.unmanned && b.population > 0)
  const closed = w.accountsDay != null && w.accountsDay > START_DAY
  const standard =
    keys.includes('living') || keys.includes('essential')
      ? livingStandard(live)
      : undefined
  const macro =
    keys.includes('growth') || keys.includes('prices') || keys.includes('trade')
      ? growthOf(subject)
      : undefined
  const growth = world
    ? world.growth
    : macro?.growth == null
      ? null
      : macro.growth * 100
  const inflation = world
    ? world.inflation
    : macro?.inflation == null
      ? null
      : macro.inflation * 100
  const market = (names: (name: string) => boolean) => {
    let need = 0,
      served = 0
    for (const b of live)
      for (const [name, m] of Object.entries(b.serviceMarket ?? {})) {
        if (!m || typeof m !== 'object' || !names(name)) continue
        need += m.need
        served += m.served
      }
    return need > 0 ? served / need : undefined
  }
  const f = section === '国別統計' ? w.factions[id] : undefined
  const rows: (Signal | undefined)[] = keys.map((key) => {
    const make = (
      label: string,
      value: string,
      level: Level | undefined,
      band: string,
    ): Signal => ({ key, label, value, level, band })
    if (key === 'living')
      return standard
        ? make(
            '生活水準',
            standard.score.toFixed(1) + ' / 100',
            above(standard.score, 80, 60),
            '80以上は順調、60未満は危機',
          )
        : undefined
    if (key === 'essential')
      return standard
        ? make(
            '水・食料・電力の充足',
            percentPoints(standard.essential * 100),
            above(standard.essential, 0.98, 0.9),
            '98%以上は順調、90%未満は危機',
          )
        : undefined
    if (key === 'jobs') {
      if (!home) return
      const total = laborTotals(live)
      const rate = total && laborMetrics(total).unemployment
      return make(
        '失業率',
        rate == null ? '未集計' : percentPoints(rate),
        rate == null ? undefined : above(-rate, -6, -12),
        '6%以下は順調、12%超は危機',
      )
    }
    if (key === 'service' || key === 'medical') {
      if (!home) return
      const share = market((n) => (key === 'medical' ? n === '医療' : true))
      return make(
        key === 'medical' ? '医療の普及率' : 'サービスの充足率',
        share == null ? '未集計' : percentPoints(100 * share),
        share == null ? undefined : above(share, 0.8, 0.5),
        '80%以上は順調、50%未満は危機',
      )
    }
    if (key === 'plants') {
      let running = 0,
        standing = 0
      for (const b of live)
        for (const e of Object.values(b.businesses ?? {})) {
          if (e.state === '閉鎖') continue
          standing++
          if (e.state === '稼働') running++
        }
      return make(
        '通常稼働の施設',
        standing ? running + ' / ' + standing + ' 件' : '未集計',
        standing ? above(running / standing, 0.7, 0.4) : undefined,
        '閉鎖を除く施設の7割以上で順調、4割未満は危機',
      )
    }
    if (key === 'growth')
      return make(
        '実質成長率（前年比）',
        growth == null
          ? '比較記録なし'
          : (growth >= 0.005 ? '+' : '') + percentPoints(growth),
        growth == null ? undefined : above(growth, 0, -5),
        '0%以上は順調、−5%未満は危機',
      )
    if (key === 'prices')
      return make(
        'インフレ率（前年比）',
        inflation == null
          ? '比較記録なし'
          : (inflation >= 0.005 ? '+' : '') + percentPoints(inflation),
        inflation == null ? undefined : above(-Math.abs(inflation), -4, -10),
        '±4%以内は順調、±10%超は危機',
      )
    if (key === 'trade') {
      const a = macro?.ledger
      if (!a || !closed || !(a.gdp > 0))
        return make('貿易収支の対GDP比', '未集計', undefined, '')
      const share = (100 * (a.exports - a.imports)) / a.gdp
      return make(
        '貿易収支の対GDP比',
        (share >= 0.005 ? '+' : '') + percentPoints(share),
        above(share, -2, -8),
        '−2%以上は順調、−8%未満は危機',
      )
    }
    if (key === 'war') {
      const wars = f
        ? w.wars.filter((x) => x.attacker === f.id || x.defender === f.id)
        : w.wars
      return make(
        f ? '戦争' : '進行中の戦争',
        wars.length ? wars.length + ' 件' : 'なし',
        wars.length ? 'bad' : 'good',
        '交戦中は危機',
      )
    }
    const budget = f?.budget,
      gdp = f?.accounts?.gdp
    if (!budget || !gdp || !(gdp > 0))
      return make(
        key === 'budget' ? '財政収支の対GDP比' : '政府債務の対GDP比',
        '未集計',
        undefined,
        '',
      )
    if (key === 'budget') {
      const share = (100 * budget.balance) / gdp
      return make(
        '財政収支の対GDP比',
        (share >= 0.005 ? '+' : '') + percentPoints(share),
        above(share, -3, -8),
        '−3%以上は順調、−8%未満は危機',
      )
    }
    const share = (100 * budget.debt) / gdp
    return make(
      '政府債務の対GDP比',
      percentPoints(share) +
        '（' +
        creditAmount(budget.debt * (w.usdPerCr ?? 1)) +
        ' Cr）',
      above(-share, -100, -200),
      '100%以下は順調、200%超は危機',
    )
  })
  return rows.filter((x) => x != null)
}

export function verdict(signals: Signal[]) {
  const known = signals.filter((s) => s.level)
  const bad = known.filter((s) => s.level === 'bad'),
    warn = known.filter((s) => s.level === 'warn')
  const list = (rows: Signal[]) =>
    rows.map((s) => s.label.replace('（前年比）', '')).join('、')
  if (bad.length)
    return {
      level: 'bad' as const,
      word: '危機',
      text:
        list(bad) +
        'が危機の水準です。' +
        (warn.length ? list(warn) + 'にも注意が必要です。' : ''),
    }
  if (warn.length)
    return {
      level: 'warn' as const,
      word: '注意',
      text: list(warn) + 'が目安を外れています。',
    }
  if (known.length)
    return {
      level: 'good' as const,
      word: '順調',
      text: '下の指標はいずれも目安の範囲内です。',
    }
  return {
    level: undefined,
    word: '判定前',
    text: '判定に必要な決算がまだ揃っていません。',
  }
}
