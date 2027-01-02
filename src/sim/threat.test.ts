import { expect, it } from 'vitest'
import { assessThreat, nextDefenceReview, type DefenceReview } from './threat'

const mars = {
  theatre: 'mars',
  interest: 50,
  inhabited: false,
  opposing: 150,
  yearAgo: 100,
  defence: 100,
  approvedAid: 0,
}
const supply = {
  good: 'fuel',
  imports: 50,
  fromCounterpart: 40,
  demand90: 100,
  reserves: 10,
  alternative90: 15,
}

it('援軍と増強の停止を順に評価し、履歴不足と前年ゼロを区別する', () => {
  const aid = { ...mars, approvedAid: 100 }
  const score = (t: Parameters<typeof assessThreat>[0][number]) =>
    assessThreat([t], [], {}).score
  expect(score(mars)).toBe(68)
  expect(score(aid)).toBe(60)
  expect(score({ ...aid, yearAgo: 150 })).toBe(40)
  expect(score({ ...aid, yearAgo: undefined })).toBe(40)
  expect(score({ ...aid, yearAgo: 0 })).toBe(60)
  expect(score({ ...aid, opposing: 0, defence: 0, approvedAid: 0 })).toBe(0)
  expect(score({ ...mars, interest: 49 })).toBe(0)
  expect(score({ ...mars, interest: 0, inhabited: true })).toBe(68)
})

it('戦域と品目の最大を取り、政治的圧力は同じ要求を二重計上しない', () => {
  const result = assessThreat(
    [mars, { ...mars, theatre: 'moon', approvedAid: 100 }],
    [supply, { ...supply, good: 'food', reserves: 25 }],
    {
      subordination: true,
      cession: true,
      leadsSanctions: true,
      autonomyProposalShare: 0.3,
    },
  )
  expect(result.score).toBe(100)
  expect(result.reasons.map((r) => r.points)).toEqual([
    68, 60, 60, 48, 50, 30, 20,
  ])
  expect(result.canSeekMediation).toBe(true)
  expect(result.militaryLead).toBe(false)
  expect(
    assessThreat([], [supply], { autonomyProposalShare: 0.29 }).score,
  ).toBe(60)
  expect(
    assessThreat(
      [],
      [
        { ...supply, imports: 0 },
        { ...supply, demand90: 0 },
        { ...supply, reserves: 85 },
      ],
      {},
    ).score,
  ).toBe(0)
})

it('輸入依存だけの場合と軍事的寄与と同点の場合は増備を求めない', () => {
  const embargo = { ...supply, reserves: 0, alternative90: 0 }
  const tied = { ...mars, defence: 0, yearAgo: 150 }
  for (const theatres of [[], [tied]]) {
    const assessment = assessThreat(theatres, [embargo], {})
    expect(assessment.score).toBe(80)
    expect(assessment.militaryLead).toBe(false)
    expect(assessment.canSeekMediation).toBe(false)
    expect(
      nextDefenceReview({ high: 2, low: 0, reinforcing: false }, assessment)
        .reinforcing,
    ).toBe(false)
  }
})

it('軍備が主因の3期で検討開始、45未満が12期続いて解除する', () => {
  let state: DefenceReview | undefined
  const advance = (score: number) => {
    state = nextDefenceReview(state, {
      score,
      reasons: [],
      militaryLead: true,
      canSeekMediation: false,
    })
    return state.reinforcing
  }
  expect([65, 65, 64, 65, 65, 65].map(advance)).toEqual([
    false,
    false,
    false,
    false,
    false,
    true,
  ])
  for (let i = 0; i < 11; i++) expect(advance(40)).toBe(true)
  expect(advance(45)).toBe(true)
  state = JSON.parse(JSON.stringify(state))
  for (let i = 0; i < 11; i++) expect(advance(40)).toBe(true)
  expect(advance(40)).toBe(false)
})
