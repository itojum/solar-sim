import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { earthCountries } from '../data/earthCountries'
import { createEarthUnions } from '../sim/unions'
import { OpeningUnions } from './OpeningUnions'

it('外交資料で複数加盟、脱退、加盟候補、台帳のない旧セーブを区別する', () => {
  const ids = new Map(earthCountries.map((c) => [c.id, 'f-' + c.id]))
  const ledger = { unions: createEarthUnions(ids, 0), protected: {} }
  const render = (country: string, day = 0) =>
    renderToStaticMarkup(
      <OpeningUnions
        country={country}
        ledger={ledger}
        id={ids.get(country)!}
        day={day}
      />,
    )
  const japan = render('jp')
  expect(japan).toContain('国際連合')
  expect(japan).toContain('RCEP')
  expect(japan).toContain('CPTPP')
  ledger.unions
    .find((u) => u.id === 'RCEP')!
    .members.find((m) => m.country === 'f-jp')!.until = 1
  expect(render('jp', 1)).not.toContain('RCEP')
  expect(render('jp', 1)).toContain('CPTPP')
  expect(render('tr')).toContain('未加盟')
  expect(
    renderToStaticMarkup(<OpeningUnions country="jp" id="f-jp" day={0} />),
  ).toBe('')
})

it('外交資料では二国間の貿易協定も国家連合の条項として表示する', () => {
  const side = {
    benefit: 0,
    balance: 0,
    stress: 0,
    share: 0,
    protected: [16],
    preferred: [15],
  }
  const t = {
    level: 1,
    since: 0,
    periods: 6,
    waitUntil: 0,
    reason: '交渉',
    sides: { f0: side, f1: side },
  }
  const html = renderToStaticMarkup(
    <OpeningUnions
      country="jp"
      id="f0"
      day={3}
      ledger={{ unions: [], protected: {} }}
      treaties={{ 'f0|f1': t }}
    />,
  )
  expect(html).toContain('優遇貿易協定・f1')
  expect(html).toContain('品目別関税軽減')
  expect(html).toContain('批准済み')
})

it('批准されても制裁で優遇を失った相手を条項別に表示する', () => {
  const ids = new Map(earthCountries.map((c) => [c.id, 'f-' + c.id]))
  const ledger = {
    unions: createEarthUnions(ids, 0).filter((u) => u.id === 'EU'),
    protected: {},
  }
  const view = (day: number) =>
    renderToStaticMarkup(
      <OpeningUnions
        country="de"
        id="f-de"
        day={day}
        ledger={ledger}
        suspended={{ 'f-de|f-fr': 30 }}
      />,
    )
  const rows = view(0)
    .split('</tr>')
    .filter((r) => r.includes('制裁による優遇停止　f-fr'))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toContain('関税撤廃')
  expect(view(30)).not.toContain('制裁による優遇停止')
  expect(view(30)).toContain('対外通商を委譲')
})

it('開戦前に保証対象・援助理由・第三国介入の条件を批准国が確認できる', () => {
  const ids = new Map(earthCountries.map((c) => [c.id, 'f-' + c.id]))
  const union = createEarthUnions(ids, 0).find((u) => u.id === 'EU')!
  const pact = {
    required: false,
    since: 1,
    ratified: ['f-de', 'f-fr'],
    scope: { kind: 'all' as const },
  }
  union.clauses.push(
    {
      ...pact,
      name: '独立・中立保証',
      targets: ['f-fr'],
      defence: { guarantee: '中立保証' },
    },
    {
      ...pact,
      name: '参戦理由を指定した同盟国援助',
      defence: { causes: ['独立保証', '限定防衛'] },
    },
    {
      ...pact,
      name: '参戦理由を指定した同盟国援助',
      targets: ['f-de'],
      defence: { intervention: true, offensive: true },
    },
  )
  const view = (day: number) =>
    renderToStaticMarkup(
      <OpeningUnions
        country="de"
        id="f-de"
        day={day}
        ledger={{ unions: [union], protected: {} }}
      />,
    )
  expect(view(0)).not.toContain('中立保証の対象')
  const html = view(1)
  expect(html).toContain('中立保証の対象　f-fr')
  expect(html).toContain('援助の発動理由　独立保証・限定防衛')
  expect(html).toContain('援助対象　f-de')
  expect(html).toContain('第三国の参戦後に介入を審議')
  expect(html).toContain('開戦側への援助も審議')
})
