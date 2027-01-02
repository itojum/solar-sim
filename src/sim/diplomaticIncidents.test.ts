import { expect, it } from 'vitest'
import { relationKey, YEAR } from './core'
import {
  applyDiplomaticIncident,
  infamyAt,
  updateInterest,
  type DiplomaticIncident,
  type IncidentLedger,
  type InterestIndex,
} from './diplomaticIncidents'

function fixture() {
  const ledger: IncidentLedger = { infamy: {}, processed: {} }
  const relations: Record<string, number> = {}
  const index: InterestIndex = new Map()
  const event: DiplomaticIncident = {
    actor: 'a',
    victim: 'b',
    day: 1,
    actionId: 'one',
    regions: ['mars'],
    guarantors: ['d'],
    clauses: ['truce'],
    violations: [{ kind: 'ceasefire', agreement: '1', theatre: 'mars' }],
  }
  function apply(overrides: Partial<DiplomaticIncident> = {}) {
    return applyDiplomaticIncident(
      ledger,
      relations,
      index,
      ['europe', 'westAsia'],
      {
        ...event,
        ...overrides,
      },
    )
  }
  return { event, ledger, index, relations, apply }
}

it('counts one attack across multiple reports and preserves its pre-attack interests', () => {
  const { ledger, index, relations, event, apply } = fixture()
  ledger.infamy.a = { day: 1, value: 40 }
  updateInterest(index, 'mars', 'b', { capital: true })
  updateInterest(index, 'mars', 'c', { inhabited: true })
  updateInterest(index, 'mars', 'e', { trade: { regional: 15, total: 100 } })
  updateInterest(index, 'earth', 'f', { inhabited: true })
  const report = apply({
    violations: [
      ...event.violations,
      { kind: 'nonAggression' },
      { kind: 'localWar', war: 'x' },
    ],
  })
  expect(report).toMatchObject({ before: 40, points: 30, after: 70 })
  expect(infamyAt(ledger, 'a', 1 + YEAR * 10)).toBeCloseTo(35)
  expect(ledger.infamy.a.value).toBe(70)
  expect(relations).toEqual({
    [relationKey('b', 'a')]: -90,
    [relationKey('c', 'a')]: -30,
    [relationKey('d', 'a')]: -21,
    [relationKey('e', 'a')]: -15,
  })
  updateInterest(index, 'mars', 'b', {})
  expect(report?.reactions.find((r) => r.country === 'b')?.grounds).toEqual([
    { region: 'mars', reasons: ['capital'] },
  ])
  const saved = JSON.parse(JSON.stringify(ledger))
  expect(
    applyDiplomaticIncident(saved, relations, index, [], event),
  ).toBeUndefined()
  expect(apply({ actionId: 'two' })).toBeUndefined()
  expect(relations[relationKey('b', 'a')]).toBe(-90)
  expect(
    apply({
      actionId: 'three',
      violations: [{ kind: 'ceasefire', agreement: '2', theatre: 'mars' }],
    })?.points,
  ).toBe(30)
  expect(relations[relationKey('b', 'a')]).toBe(-100)
})

it('rolls regions up to Earth without spreading orbital or regional ties to other regions', () => {
  const { index, apply, relations } = fixture()
  updateInterest(index, 'europe', 'tr', { inhabited: true })
  updateInterest(index, 'westAsia', 'tr', { capital: true })
  updateInterest(index, 'earth', 'x', { unoccupiedBase: true })
  updateInterest(index, 'europe', 'y', { approvedColony: true })
  const regional = apply({ regions: ['westAsia'], guarantors: [] })
  expect(regional?.reactions.map((r) => r.country)).toEqual(['b', 'tr'])
  const planet = apply({
    actionId: 'planet',
    regions: ['earth', 'europe'],
    guarantors: ['tr'],
    violations: [{ kind: 'neutrality' }],
  })
  expect(
    planet?.reactions.find((r) => r.country === 'tr')?.grounds,
  ).toHaveLength(2)
  expect(relations[relationKey('tr', 'a')]).toBe(-50)
  expect(relations[relationKey('a', 'x')]).toBe(-16)
  expect(relations[relationKey('a', 'y')]).toBe(-6)
})

it('uses the strongest remaining reason and drops zero interest from the index', () => {
  const { index, apply } = fixture()
  const trade = { regional: 1, total: 10 }
  updateInterest(index, 'mars', 'x', {
    subjectSettlement: true,
    trade,
    approvedColony: true,
  })
  expect(index.get('mars')?.get('x')?.score).toBe(70)
  updateInterest(index, 'mars', 'x', { trade, approvedColony: true })
  expect(index.get('mars')?.get('x')?.score).toBe(50)
  const report = apply({
    regions: [],
    violations: [{ kind: 'default', obligation: 'payment' }],
  })
  expect(report?.reactions.map((r) => r.country)).toEqual(['b', 'd'])
  updateInterest(index, 'mars', 'x', { trade: { regional: 0, total: 0 } })
  expect(index.size).toBe(0)
})

it('charges only the difference on escalation, decays before adding and does not cap infamy', () => {
  const { apply, ledger } = fixture()
  expect(infamyAt(ledger, 'a', 1)).toBe(0)
  expect(apply({ violations: [] })).toBeUndefined()
  expect(
    apply({ actionId: 'local', violations: [{ kind: 'localWar', war: 'w' }] })
      ?.points,
  ).toBe(10)
  const day = 1 + 10 * YEAR
  expect(
    apply({
      actionId: 'escalation',
      day,
      violations: [{ kind: 'totalWar', war: 'w' }],
    }),
  ).toMatchObject({
    before: 5,
    after: 20,
    points: 15,
  })
  expect(
    apply({
      actionId: 'again',
      day,
      violations: [{ kind: 'totalWar', war: 'w' }],
    }),
  ).toBeUndefined()
  for (const actionId of ['first', 'second', 'third']) {
    apply({ actionId, day, violations: [{ kind: 'protectedMission' }] })
  }
  expect(infamyAt(ledger, 'a', day)).toBe(125)
})
