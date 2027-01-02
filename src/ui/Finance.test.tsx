import { it, expect } from 'vitest'
import type { Treaty } from '../sim/treaties'
import { date } from './common'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { relationKey } from '../sim/core'
import { products } from '../sim/products'
import { Finance, BudgetBreakdown } from './Finance'
import { fiscalSnapshot } from '../sim/budget'
import type { Sample } from '../worker/types'
function agreement(level: number, since: number): Treaty {
  const common = { stress: 0, share: 0.25, protected: [], preferred: [] }
  return {
    level,
    since,
    reason: '国内産業への影響を考慮',
    periods: 7,
    waitUntil: 0,
    sides: {
      f0: { ...common, benefit: 26, balance: -30, protected: [21] },
      f1: { ...common, benefit: 41, balance: 30, preferred: [21] },
    },
  }
}

it('exposes the selected country, fiscal graph, tax breakdown and import duties', () => {
  const world = createWorld(2026)
  const series: Sample[] = []
  for (let i = 1; i <= 120; i++) {
    step(world)
    if (i % 30 === 0)
      series.push({ day: world.day, fiscal: fiscalSnapshot(world), data: {} })
  }
  const html = renderToStaticMarkup(
    <Finance save={{ world, series, version: 1 }} />,
  )
  for (const label of [
    '歳入・歳出の推移',
    '財政収支 ＝ 歳入 − 歳出',
    '貿易が黒字でも',
    '軍備',
    '政府債務',
    '実効所得税率',
    '課税給与総額',
    '輸入税率',
    '準備金',
    world.factions.f0.name,
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/undefined|NaN|Infinity/)
})

it('draws annual government receipts and spending separately, including a safe first-month state', () => {
  const world = createWorld(19),
    f = world.factions.f0
  const render = () => renderToStaticMarkup(<BudgetBreakdown f={f} />)
  expect(render()).toContain('最初の30日分')
  for (let i = 0; i < 30; i++) step(world)
  const html = render()
  for (const label of [
    '歳入の構成比',
    '歳出の構成比',
    '年換算・Cr',
    '所得税',
    '法人税',
    '利払い',
    '軍備',
    '研究開発',
    '社会保障',
  ])
    expect(html).toContain(label)
  expect(html).toContain('budgetTrack')
  expect(html).not.toContain('stroke-dasharray')
  expect(html).not.toContain('>0.0%<')
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
})
it('separates current government accounts from their time series in credits', () => {
  const world = createWorld(16)
  const series: Sample[] = []
  for (let i = 1; i <= 60; i++) {
    step(world)
    if (i % 30 === 0)
      series.push({ day: world.day, data: {}, fiscal: fiscalSnapshot(world) })
  }
  world.usdPerCr = 5
  const b = world.factions.f0.budget!
  b.revenue = b.balance = 123.4
  const render = (part: 'detail' | 'statistics') =>
    renderToStaticMarkup(
      <Finance save={{ world, series, version: 1 }} mode="財政" part={part} />,
    )
  const detail = render('detail')
  expect(detail).not.toContain('歳入内訳（Cr / 年）')
  expect(detail).toContain('人口と歳入の比較')
  expect(detail).toContain('617')
  expect(detail).not.toMatch(/finPlot|米ドル/)
  const chart = render('statistics')
  expect(chart).toContain('歳入・歳出の推移')
  expect(chart).toContain('617')
  expect(b.revenue).toBe(123.4)
  expect(chart).not.toMatch(/財政指標|finHead|人口と歳入の比較|歳入内訳|米ドル/)
})

it('shows product-level evidence, external customs coordination and final partner rates', () => {
  const world = createWorld(2026)
  const { f0: f, f1: partner, f2: other, f3: blocked } = world.factions
  world.usdPerCr = 2
  f.policy = '輸出主導'
  partner.policy = '自由貿易'
  world.treaties = { [relationKey(f.id, partner.id)]: agreement(3, world.day) }
  f.customsPartner = partner.id
  partner.customsPartner = f.id
  world.relations[relationKey(f.id, partner.id)] = 91
  world.relations[relationKey(f.id, other.id)] = 42
  world.relations[relationKey(f.id, blocked.id)] = -60
  const values = (amount: number) =>
    products.map((_, i) => (i === 21 ? amount : 0))
  f.duties = {
    day: world.day,
    periods: 12,
    balance: -20,
    gdp: 500,
    dependency: values(0.375),
    capacity: values(30),
    demand: values(25),
    adjustment: values(0.02),
  }
  const html = renderToStaticMarkup(
    <Finance
      save={{ world, series: [], version: 1 }}
      id={f.id}
      mode="貿易"
      part="detail"
    />,
  )
  for (const label of [
    '基本税率',
    '12%',
    '+2',
    '通常税率',
    '9.5%',
    partner.name + 'との平均',
    '直近12期（360日）',
    '-40 Cr',
    '赤字率 4%',
    '37.5%',
    '平均内需の120%を生産可能',
    '原則1回で最大3ポイント',
    '貿易のある国',
  ])
    expect(html).toContain(label)
  // Nations without any trade stay off the list.
  expect(html).not.toContain(blocked.name)
  expect(html).not.toContain(other.name)
  const row = html
    .match(/<tr>.*?<\/tr>/g)
    ?.filter((r) => r.includes(partner.name))
    .join('')
  expect(html).toContain('相手国別の取引と協定（全品目）')
  expect(html.split('品目別の関税')[0]).not.toContain('自国の輸入税率')
  expect(row).toContain('関税同盟')
  expect(row?.match(/>0%<\/b>/g)).toHaveLength(2)
  expect(html).not.toMatch(/18％|undefined|Infinity|NaN/)
})

it('distinguishes missing tariff history from zero GDP and zero demand', () => {
  const world = createWorld(21)
  const f = world.factions.f0
  const render = () =>
    renderToStaticMarkup(
      <Finance
        save={{ world, series: [], version: 1 }}
        id={f.id}
        mode="貿易"
        part="detail"
      />,
    )
  delete f.duties
  const fresh = render()
  expect(fresh).toContain('見直しデータは未集計')
  expect(fresh).toContain('通常税率')
  expect(fresh).not.toContain('期間中の貿易収支')
  const zeros = products.map(() => 0)
  f.duties = {
    day: world.day,
    periods: 3,
    balance: 0,
    gdp: 0,
    dependency: zeros,
    capacity: zeros,
    demand: zeros,
    adjustment: zeros,
  }
  const zero = render()
  expect(zero).toContain('期間中の内需なし')
  expect(zero).toContain('赤字率 —')
  expect(zero).not.toMatch(/未集計|NaN|undefined|Infinity/)
})

it('presents the reviewed bilateral balance in credits and separates temporary duties by importer', () => {
  const world = createWorld(53)
  const { f0: local, f1: partner } = world.factions
  world.usdPerCr = 4
  local.policy = '輸出主導'
  partner.policy = '輸出主導'
  world.relations[relationKey(local.id, partner.id)] = 47
  const until = world.day + 70
  world.treatyDay = world.day
  world.treaties = {
    [relationKey(local.id, partner.id)]: agreement(1, world.day),
  }
  local.safeguards = {
    21: {
      rate: 0.07,
      started: world.day - 110,
      until,
      reapplyAfter: until + 180,
      baseline: 12,
      recent: 40,
      outputBefore: 20,
      outputNow: 10,
    },
  }
  const render = () =>
    renderToStaticMarkup(
      <Finance
        save={{ world, series: [], version: 1 }}
        id={local.id}
        mode="貿易"
        part="detail"
      />,
    )
  const html = render()
  const row = html
    .match(/<tr>.*?<\/tr>/g)
    ?.filter((r) => r.includes(partner.name))
    .join('')
  for (const text of [
    '-120 Cr',
    '7期（210日）計',
    '国内産業への影響を考慮',
    '自国 26点 ／ 相手国 41点',
    '優遇貿易協定',
    '優遇対象外',
    '優遇・半減',
    '19%',
    '6%',
    '緊急関税 ＋7ポイント',
    date(until) + ' 失効',
  ])
    expect(row).toContain(text)
  expect(row?.match(/緊急関税/g)).toHaveLength(1)
  expect(html).toContain('優遇貿易協定は選定品目')
  expect(html).not.toContain('自国 0点 ／ 相手国 0点')
  expect(html).toContain('輸入量は12から40')
  expect(html).not.toMatch(/基礎15品目|資源供給協定|NaN|Infinity|undefined/)
  world.day = until
  expect(render()).not.toContain('緊急関税 ＋7ポイント')
  world.treaties[relationKey(local.id, partner.id)].level = 2
  const free = render()
    .match(/<tr>.*?<\/tr>/g)
    ?.filter((r) => r.includes(partner.name))
    .join('')
  for (const text of ['自由貿易協定', '保護品目', '協定免税', '12%', '0%'])
    expect(free).toContain(text)
  partner.overlordId = local.id
  const subject = render()
    .match(/<tr>.*?<\/tr>/g)
    ?.filter((r) => r.includes(partner.name))
    .join('')
  expect(subject).toContain('宗主国・属国')
  expect(subject?.match(/>0%<\/b>/g)).toHaveLength(2)
})
it('computes the effective rate from matched cash payroll and taxes, separately from policy rates', async () => {
  const { captureClosing, averagedWorld, summarize } =
    await import('../worker/periods')
  const { FiscalContext } = await import('./FiscalContext')
  const world = createWorld(2026)
  for (let i = 0; i < 30; i++) step(world)
  const f = world.factions.f0,
    b = f.budget!
  expect(b.taxablePayroll).toBeCloseTo(
    (Object.values(world.bases)
      .filter((x) => x.ownerId === f.id)
      .reduce((s, x) => s + (x.labor?.payroll ?? 0), 0) *
      365.2425) /
      30,
    3,
  )
  expect(b.income).toBeCloseTo(b.taxablePayroll! * 0.2, 3)
  b.taxablePayroll = 100
  b.income = 20
  const first = captureClosing(world)
  b.taxablePayroll = 300
  b.income = 81
  b.finance!.incomeRate = 0.27
  b.nextIncomeRate = 0.26
  const last = captureClosing(world)
  const render = () =>
    renderToStaticMarkup(
      <FiscalContext
        faction={averagedWorld(world, summarize([first, last])).factions.f0}
        rate={1}
      />,
    )
  expect(render()).toContain('25.3%')
  expect(render()).toContain('27.0%')
  expect(render()).toContain('26.0%')
  first.ff0.pop()
  expect(render()).not.toContain('25.3%')
})

it('separates transfer flows in finance and shows the matching partner in diplomacy', async () => {
  const { Sovereignty } = await import('./Sovereignty')
  const { closeBudget } = await import('../sim/budget')
  const w = createWorld(19),
    lord = w.factions.f0,
    subject = w.factions.f1
  subject.overlordId = lord.id
  for (const f of Object.values(w.factions)) {
    f.accounts!.gdp = 1000
    f.accounts!.customs = 100
    f.accounts!.household = 0
  }
  w.bases.b1.damage = 0.15
  closeBudget(w)
  const payer = renderToStaticMarkup(<BudgetBreakdown f={lord} />)
  const receiver = renderToStaticMarkup(<BudgetBreakdown f={subject} />)
  expect(payer).toContain('上納金収入')
  expect(payer).toContain('交付金支出')
  expect(payer).toContain('属国への投資')
  expect(receiver).toContain('上納金支払')
  expect(receiver).toContain('交付金収入')
  expect(receiver).toContain('インフラ投資受入')
  expect(receiver).toContain('受入資金の工事費')
  const diplomacy = renderToStaticMarkup(
    <Sovereignty w={w} f={subject} goNation={() => {}} />,
  )
  expect(diplomacy).toContain('資金移動')
  expect(diplomacy).toContain(lord.name)
  expect(diplomacy).not.toMatch(/NaN|Infinity/)
})

it('separates annual reparations from active cumulative peace terms and infrastructure costs', async () => {
  const { closeBudget } = await import('../sim/budget')
  const world = createWorld(19)
  closeBudget(world)
  const [payer, recipient, other] = Object.values(world.factions)
  world.usdPerCr = 5
  const pie = (f: typeof payer) =>
    renderToStaticMarkup(<BudgetBreakdown f={f} rate={world.usdPerCr} />)
  const detail = (id: string, part: 'detail' | 'statistics' = 'detail') =>
    renderToStaticMarkup(
      <Finance
        id={id}
        mode="財政"
        part={part}
        save={{ world, series: [], version: 1 }}
      />,
    )
  expect(detail(payer.id)).not.toContain('講和後の賠償と復興')
  expect(pie(payer)).not.toContain('賠償金')
  payer.budget!.reparationsPaid = 17
  recipient.budget!.reparationsReceived = 17
  expect(pie(payer)).toContain('賠償金支払')
  expect(pie(payer)).toContain('85 Cr')
  expect(pie(payer)).not.toContain('賠償金受取')
  expect(pie(recipient)).toContain('賠償金受取')
  expect(pie(recipient)).not.toContain('賠償金支払')
  const base = world.bases[recipient.capitalId]
  world.postwar = [
    {
      baseId: base.id,
      host: recipient.id,
      payer: payer.id,
      recipient: recipient.id,
      start: world.day - 30,
      end: world.day + 90,
      limit: 300,
      paid: 42,
      spent: 23,
      floor: 0.12,
      remainingDamage: 0.035,
    },
  ]
  const html = detail(payer.id)
  for (const label of [
    '適用中の講和条件',
    base.name,
    payer.name,
    recipient.name,
    '自国が支払う',
    '残り90日',
    '上限 1,500 Cr',
    '210 Cr',
    '115 Cr',
    '3.5%',
    'インフラ支出の内数',
  ])
    expect(html).toContain(label)
  expect(detail(recipient.id)).toContain('自国が受け取る')
  expect(detail(other.id)).not.toContain('適用中の講和条件')
  expect(detail(payer.id, 'statistics')).not.toContain('適用中の講和条件')
  world.day += 90
  world.postwar[0].remainingDamage = 0
  expect(detail(payer.id)).toContain('本日まで')
  expect(detail(payer.id)).toContain('残損傷なし')
  world.day++
  expect(detail(payer.id)).not.toContain('講和後の賠償と復興')
})
