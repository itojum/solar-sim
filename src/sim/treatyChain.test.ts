import { expect, it } from 'vitest'
import { type ClauseName, type UnionLevel } from '../data/unionClauses'
import {
  resolveTreatyChain,
  type Trigger,
  type ChainState,
  type Commitment,
} from './treatyChain'

function rule(
  id: string,
  protectedId: string,
  respondent: string,
  reason: Commitment['reason'],
): Commitment {
  const names: Record<Commitment['reason'], ClauseName> = {
    独立保証: '独立・中立保証',
    中立保証: '独立・中立保証',
    同盟援助: '参戦理由を指定した同盟国援助',
    第三国介入: '参戦理由を指定した同盟国援助',
    限定防衛: '対象国と戦域を限る共同参戦',
    広域防衛: '相手を限定しない共同防衛審議',
  }
  const level: UnionLevel =
    reason === '広域防衛'
      ? 4
      : reason === '同盟援助' || reason === '第三国介入'
        ? 3
        : 2
  const ratified = [protectedId, respondent]
  return {
    id,
    protected: protectedId,
    respondent,
    reason,
    causes: ['独立保証'],
    union: {
      id,
      name: id,
      level,
      admission: ['協力'],
      members: ratified.map((country) => ({ country, since: 0 })),
      clauses: [
        {
          name: names[reason],
          since: 0,
          required: true,
          scope: { kind: 'area', area: '欧州' },
          ratified,
          targets: reason === '限定防衛' ? ['AT'] : [protectedId],
        },
      ],
    },
    clauseIndex: 0,
  }
}
function setup() {
  const war: ChainState = {
    warId: 'w',
    attacker: 'AT',
    defender: 'RS',
    entries: [],
    processed: [],
    held: [],
  }
  const attack: Trigger = {
    id: 'attack',
    kind: '先制攻撃',
    actor: 'AT',
    victim: 'RS',
    site: { area: '欧州', body: 'earth', orbit: false },
    theatre: 'europe',
    day: 1,
  }
  const crossing: Trigger = {
    ...attack,
    id: 'crossing',
    kind: '中立侵害',
    day: 2,
    actor: 'DE',
    victim: 'BE',
  }
  const support = rule('03', 'AT', 'DE', '第三国介入')
  support.hearing = {
    requested: true,
    influence: new Map([
      ['AT', 1],
      ['DE', 2],
    ]),
    yes: ['DE'],
  }
  support.offensiveApproved = true
  const rules = [
    rule('01', 'RS', 'RU', '独立保証'),
    rule('02', 'RU', 'FR', '同盟援助'),
    support,
    rule('04', 'BE', 'GB', '中立保証'),
  ]
  return { war, attack, crossing, rules }
}

it('保証履行から防衛援助と攻勢支援に分岐し、中立侵害時だけ英国を招集する', () => {
  const { war, attack, crossing, rules } = setup()
  const a = resolveTreatyChain(war, attack, rules)
  expect(a.entries.map((e) => [e.country, e.side])).toEqual([
    ['RU', '防衛側'],
    ['FR', '防衛側'],
    ['DE', '開戦側'],
  ])
  expect(a.entries[1].parent).toBe(a.entries[0].id)
  expect(a.entries[2].parent).toBe(a.entries[0].id)
  expect(resolveTreatyChain(war, attack, [...rules].reverse())).toEqual(a)
  expect(
    resolveTreatyChain(a, { ...crossing, kind: '通行拒否' }, rules),
  ).toEqual(a)
  const b = resolveTreatyChain(JSON.parse(JSON.stringify(a)), crossing, rules)
  expect(b.entries.map((e) => e.country)).toEqual([
    'RU',
    'FR',
    'DE',
    'BE',
    'GB',
  ])
  expect(b.entries[3].parent).toBe(crossing.id)
  expect(b.entries[3].id).not.toBe(crossing.id)
  expect(b.entries[4].parent).toBe(b.entries[3].id)
  expect(resolveTreatyChain(b, crossing, rules)).toEqual(b)
  expect(war.entries).toEqual([])
})
it('援助条項の有無、攻勢再審査、対象戦域と発効日を分ける', () => {
  const { war, attack, rules } = setup()
  const resolve = () =>
    resolveTreatyChain(war, attack, rules).entries.map((e) => e.country)
  rules[1].union.level = 2
  expect(resolve()).toEqual(['RU', 'DE'])
  rules[2].offensiveApproved = false
  expect(resolve()).toEqual(['RU'])
  rules[2] = rule('03', 'AT', 'DE', '独立保証')
  expect(resolve()).toEqual(['RU'])
  rules[0].union.clauses[0].since = 2
  expect(resolve()).toEqual([])
  rules[0].union.clauses[0].since = 0
  attack.site = { body: 'mars', orbit: false }
  expect(resolve()).toEqual([])
})

it('循環は再招集せず、同時に両陣営から呼ばれた国は保留する', () => {
  const { war, attack, rules } = setup()
  const cycle = rule('05', 'FR', 'RU', '同盟援助')
  cycle.causes = ['同盟援助']
  rules.push(cycle)
  expect(resolveTreatyChain(war, attack, rules).entries).toHaveLength(3)
  rules.push(rule('06', 'RU', 'DE', '同盟援助'))
  const out = resolveTreatyChain(war, attack, rules)
  expect(out.held).toEqual(['DE'])
  expect(out.entries.map((e) => e.country)).toEqual(['RU', 'FR'])
})

it('広域防衛は要請と3分の2の票を要し、限定防衛は対象国を照合して優先する', () => {
  const { war, attack } = setup()
  const general = rule('01', 'RS', 'RU', '広域防衛')
  const limited = rule('02', 'RS', 'RU', '限定防衛')
  const response = () =>
    resolveTreatyChain(war, attack, [general, limited]).entries
  limited.union.clauses[0].targets = ['other']
  expect(response()).toHaveLength(0)
  general.hearing = {
    requested: true,
    influence: new Map([
      ['RS', 1],
      ['RU', 2],
    ]),
    yes: ['RS', 'RS'],
  }
  expect(response()).toHaveLength(0)
  general.hearing.yes = ['RU']
  expect(response()[0].reason).toBe('広域防衛')
  limited.union.clauses[0].targets = ['AT']
  expect(response()[0].reason).toBe('限定防衛')
})
