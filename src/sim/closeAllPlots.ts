import { baseIndex } from './baseIndex'
import { closePlots, type Liens } from './plots'
import { closeServicePlots } from './servicePlots'
import { closeActivityPlots } from './activityPlots'
import type { World } from './types'

// Only step owns the complete sequence of these three phases. A new
// directory on load or membership change invalidates all plot references.
// A failed close does not publish the next list.
const journals = new WeakMap<ReturnType<typeof baseIndex>, Liens>()
export function closeAllPlots(w: World, monthly = false) {
  const key = baseIndex(w)
  let liens: Liens | undefined
  if (monthly) {
    liens = journals.get(key)
    if (!liens) {
      liens = { day: NaN, entries: [] }
      journals.set(key, liens)
    }
  } else journals.delete(key)
  closePlots(w, liens)
  closeServicePlots(w)
  closeActivityPlots(w, liens)
  if (liens) liens.day = w.day
}
