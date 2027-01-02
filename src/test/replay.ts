import type { Command } from '../sim/types'

type Engine = Pick<
  typeof import('../sim'),
  'createWorld' | 'step' | 'intervene'
>

export type Replay = {
  seed: number
  days: number
  // 開始から何日進めた直後か。同じ日の介入は配列順に適用する。
  actions: readonly { after: number; command: Command }[]
}

type Difference = {
  path: string[]
  reference: unknown
  candidate: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

// 世界の列挙可能なデータを直接比較する。JSONでは消える未定義の欄や、
// 後の処理順に影響する辞書のキー順も調べる。パスは差があるときだけ作る。
export function firstDifference(
  a: unknown,
  b: unknown,
): Difference | undefined {
  if (Object.is(a, b)) return
  if (Array.isArray(a) && Array.isArray(b)) {
    // 物資台帳などの数値列は、毎日全添字の文字列を生成せずに照合する。
    if (a.length !== b.length)
      return { path: ['length'], reference: a.length, candidate: b.length }
    for (let i = 0; i < a.length; i++) {
      if (Object.is(a[i], b[i])) {
        if (a[i] === undefined && Object.hasOwn(a, i) !== Object.hasOwn(b, i))
          return {
            path: [String(i), '<present>'],
            reference: Object.hasOwn(a, i),
            candidate: Object.hasOwn(b, i),
          }
        continue
      }
      const diff = firstDifference(a[i], b[i])
      if (diff) {
        diff.path.unshift(String(i))
        return diff
      }
    }
    return
  }
  if (!isRecord(a) || !isRecord(b) || Array.isArray(a) || Array.isArray(b)) {
    return { path: [], reference: a, candidate: b }
  }
  const left = Object.keys(a)
  const right = Object.keys(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const key = left[i]
    if (key !== right[i]) {
      return {
        path: ['<keys>', String(i)],
        reference: key,
        candidate: right[i],
      }
    }
    const diff = firstDifference(a[key], b[key])
    if (diff) {
      diff.path.unshift(key)
      return diff
    }
  }
}

// 世界全体の照合は進行より重い。`every` 日ごとと介入の前後、最終日に照合し、
// 差があれば最初からやり直し、最後に一致した照合より後を1日ずつ照合して、
// 最初に異なる日を特定する。
export function compareReplay(
  input: Replay,
  reference: Engine,
  candidate: Engine,
  every = 1,
) {
  const first = replay(input, reference, candidate, every)
  return first.diff && every > 1
    ? (replay(input, reference, candidate, 1, first.matched).diff ?? first.diff)
    : first.diff
}

function replay(
  input: Replay,
  reference: Engine,
  candidate: Engine,
  every: number,
  // この日までは一致を確認済みとして照合を省く。
  skip = -1,
) {
  const { seed, days, actions } = input
  if (
    !Number.isSafeInteger(days) ||
    days < 0 ||
    actions.some(
      ({ after }, i) =>
        !Number.isSafeInteger(after) ||
        after < 0 ||
        after > days ||
        (i > 0 && after < actions[i - 1].after),
    )
  )
    throw new RangeError('介入日は0日目から終了日までの昇順で指定する')

  const a = reference.createWorld(seed)
  const b = candidate.createWorld(seed)
  if (a === b) throw new Error('比較する世界が同一のオブジェクトです')
  let applied = 0
  let matched = skip
  function check(elapsed: number) {
    const diff = firstDifference(a, b)
    if (diff)
      return {
        ...diff,
        seed,
        elapsed,
        day: a.day,
        actions: actions.slice(0, applied),
        rngState: { reference: a.rngState, candidate: b.rngState },
      }
  }
  for (let elapsed = 0; elapsed <= days; elapsed++) {
    if (elapsed > 0) {
      reference.step(a)
      candidate.step(b)
    }
    if (
      elapsed > skip &&
      (elapsed % every === 0 ||
        elapsed === days ||
        actions[applied]?.after === elapsed)
    ) {
      const diff = check(elapsed)
      if (diff) return { diff, matched }
    }
    while (actions[applied]?.after === elapsed) {
      const { command } = actions[applied++]
      reference.intervene(a, { ...command })
      candidate.intervene(b, { ...command })
      if (elapsed <= skip) continue
      const diff = check(elapsed)
      if (diff) return { diff, matched }
    }
    if (elapsed % every === 0) matched = Math.max(matched, elapsed)
  }
  return { diff: undefined, matched }
}
