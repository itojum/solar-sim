import { intervene, step } from '../sim'
import type { Command, World } from '../sim/types'
import type { Policy } from './types'

type Reason = 'limit' | 'yield' | 'slow' | 'stop'

// Commands belong to the current day, including when paused. History must
// observe each closing before another day mutates the same world.
export function createEngine(world: World, onClosing: () => void) {
  let calls = 0
  function advance(
    limit: number,
    commands: readonly Command[],
    policy: Policy,
    shouldYield?: () => boolean,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('day limit')
    calls++
    const applied = commands.map((command) => {
      const count = world.commands.length
      intervene(world, command)
      return world.commands.length > count
    })
    let days = 0
    let reason: Reason = 'limit'
    while (days < limit) {
      const before = world.chronicle.length
      step(world)
      days++
      const closed = world.accountsDay === world.day
      if (closed) onClosing()
      for (let i = before; i < world.chronicle.length; i++) {
        const mode = policy[world.chronicle[i].kind]
        if (mode === 'stop') {
          reason = 'stop'
          break
        }
        if (mode === 'slow') reason = 'slow'
      }
      if (reason !== 'limit') break
      if (days < limit && (closed || days % 8 === 0) && shouldYield?.()) {
        reason = 'yield'
        break
      }
    }
    return { days, reason, applied, day: world.day, events: world.chronicle.length }
  }
  return { world, advance, get calls() { return calls } }
}
