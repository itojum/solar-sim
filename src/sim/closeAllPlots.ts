import { closePlots } from './plots'
import { closeServicePlots } from './servicePlots'
import { closeActivityPlots } from './activityPlots'
import type { World } from './types'

export function closeAllPlots(w: World) {
  closePlots(w)
  closeServicePlots(w)
  closeActivityPlots(w)
}
