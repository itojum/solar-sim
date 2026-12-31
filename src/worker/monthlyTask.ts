import { closeRegions, transfers } from '../sim/regionalBooks'
import type { MonthlyPacket } from './monthly'

onmessage = ({ data }: MessageEvent<MonthlyPacket>) => {
  closeRegions(data.page)
  self.postMessage(data, { transfer: transfers(data.page) })
}
