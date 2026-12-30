import { closePlots } from './plots'
import { closeServicePlots } from './servicePlots'
import { closeActivityPlots } from './activityPlots'
import { beginPlots } from './plotWasm'
import type { World } from './types'

export function closeAllPlots(w: World) {
  const batch = beginPlots(w)
  closePlots(w, batch)
  closeServicePlots(w, batch)
  closeActivityPlots(w, batch)
  batch?.flush()
}
