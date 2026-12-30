import { closeRegions } from '../sim/regionalBooks'
import type { MonthlyPacket } from './monthly'

onmessage = ({ data }: MessageEvent<MonthlyPacket>) => {
  closeRegions(data.page)
  const buffer = data.page.data.buffer
  self.postMessage(data, {
    transfer: buffer instanceof ArrayBuffer ? [buffer] : [],
  })
}
