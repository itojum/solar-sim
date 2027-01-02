import { expect, it } from 'vitest'
import { resolvePromotion, type PromotionMotion } from './unionPromotion'
import { createEarthUnions, electorate, eligibleParties } from './unions'
import { YEAR } from './core'

const countries = ['de', 'fr', 'it', 'es']
function fixture(weight = 12) {
  const unions = createEarthUnions(new Map(countries.map((id) => [id, id])), 0)
  const motion: PromotionMotion = {
    unionId: 'EU',
    day: 300,
    influence: new Map([
      ['de', 52 - weight],
      ['fr', 28],
      ['it', 20],
      ['es', weight],
    ]),
    ballots: new Map([
      ['de', '賛成'],
      ['fr', '賛成'],
      ['it', '賛成'],
      ['es', '離脱'],
    ]),
  }
  return { unions, motion }
}
function ok(ratified: readonly string[]) {
  return {
    distanceAllowed: true,
    conditionsMet: true,
    settlementFunded: true,
    delegationAllowed: true,
    ratified,
  }
}

it('反対29.99点の離脱を昇格と同日に反映し、別の連合での権利を維持する', () => {
  const { unions, motion } = fixture(29.99)
  unions[1].clauses.push({
    name: '不可侵',
    required: false,
    ratified: ['de', 'es'],
    since: 0,
    scope: { kind: 'all' },
  })
  const before = structuredClone(unions)
  const out = resolvePromotion(unions, motion, (remaining, next) => {
    expect(next).toBe(5)
    expect(remaining).toEqual(['de', 'fr', 'it'])
    return ok(remaining)
  })
  expect(out.approved).toBe(true)
  expect(out.withdrawn).toEqual(['es'])
  const [un, eu] = out.unions
  expect(eu.level).toBe(5)
  expect(electorate(eu, 299)).toEqual(countries)
  expect(electorate(eu, 300)).toEqual(['de', 'fr', 'it'])
  expect(electorate(un, 300)).toEqual(countries)
  expect(eligibleParties(eu, eu.clauses[0], 300)).toEqual(['de', 'fr', 'it'])
  expect(eu.clauses.at(-1)!.until).toBe(300)
  expect(unions).toEqual(before)
})

it.each([30, 40])('反対%d点で議案だけを破棄し、全員残留する', (weight) => {
  const { unions, motion } = fixture(weight)
  const out = resolvePromotion(unions, motion, () => {
    throw new Error('再審査不要')
  })
  expect(out.approved).toBe(false)
  expect(out.unions).toBe(unions)
  expect(out.withdrawn).toEqual([])
  expect(out.retryAfter).toBe(300 + Math.ceil(YEAR * 3))
  expect(() =>
    resolvePromotion(unions, { ...motion, retryAfter: out.retryAfter }, ok),
  ).toThrow('発議')
})

it('複数反対、修正要求、再審査や再批准の失敗では脱退予約も解除する', () => {
  const { unions, motion } = fixture()
  const ballots = new Map(motion.ballots)
  ballots.set('it', '離脱')
  expect(resolvePromotion(unions, { ...motion, ballots }, ok).opposition).toBe(
    32,
  )
  ballots.set('it', '賛成')
  ballots.set('es', '修正要求')
  expect(resolvePromotion(unions, { ...motion, ballots }, ok).reason).toBe(
    '修正協議',
  )
  unions[1].level = 5
  for (const review of [
    () => ok(['de', 'fr']),
    () => ({ ...ok(countries), settlementFunded: false }),
  ]) {
    const out = resolvePromotion(unions, motion, review)
    expect(out.unions).toBe(unions)
    expect(out.retryAfter).toBe(300 + Math.ceil(10 * YEAR))
  }
})

it('頭数が3分の2に届かなければ影響力が小さくても全員が残留する', () => {
  const { unions, motion } = fixture()
  const ballots = new Map(motion.ballots)
  ballots.set('it', '離脱')
  const influence = new Map([
    ['de', 45],
    ['fr', 35],
    ['it', 8],
    ['es', 12],
  ])
  const out = resolvePromotion(unions, { ...motion, ballots, influence }, ok)
  expect(out.reason).toBe('賛成国数不足')
  expect(out.unions).toBe(unions)
})

it('期限付き停戦だけの協定から昇格を発議できない', () => {
  const { unions, motion } = fixture()
  const eu = unions[1]
  eu.level = 1
  eu.clauses = [
    {
      name: '停戦',
      required: true,
      ratified: countries,
      since: 290,
      until: 380,
      scope: { kind: 'area', area: '欧州' },
    },
  ]
  expect(() => resolvePromotion(unions, motion, ok)).toThrow('恒久的な協力条項')
})
