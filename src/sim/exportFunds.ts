import * as jobFields from './workplaceColumns'
import { available } from './importFunds'
import type { Base } from './types'

function localPrice(b: Base, item: number, price: number) {
  return b.plant?.salePrice?.[item] || b.plant?.price[item] || price
}

// A discounted sale needs real cash for the producer's share. Do not
// pledge payroll or borrow against the buyer's import facility.
export function exportLimit(b: Base, item: number, price: number) {
  const loss = localPrice(b, item, price) - price
  if (!(loss > 0)) return Infinity
  const free = jobFields.state(b.businesses?.商社) === '閉鎖' ? 0 : available(b)
  return Math.max(0, (b.merchants ?? 0) + free) / loss
}

// Called once for the quantity accepted at inspection.
export function postExport(
  b: Base,
  item: number,
  price: number,
  quantity: number,
) {
  const local = localPrice(b, item, price)
  const margin =
    price < local
      ? quantity * (price - local)
      : quantity * price - quantity * local
  const cash = b.merchants ?? 0
  const gap = -margin - cash
  if (
    margin < 0 &&
    gap > 0 &&
    b.businesses?.商社 &&
    jobFields.state(b.businesses.商社) !== '閉鎖'
  ) {
    const draw = Math.min(gap, available(b))
    b.businesses.商社.reserves -= draw
    b.merchants = draw - gap
  } else b.merchants = cash + margin
  return margin
}
