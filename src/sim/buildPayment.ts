import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import type { liveWorld } from '../wasm/live'
import type { Client } from './building'
import {
  homeCredit,
  projectCredit,
  borrowForProject,
  borrowForHomes,
} from './credit'
import { projectShare, welcome } from './equity'
import { material } from './materialId'
import type { Base, World, Faction, Business } from './types'

export function buildPayment(
  live: ReturnType<typeof liveWorld>,
  w: World,
  b: Base,
  f: Faction,
  client: Client,
  units: number,
  progress?: { kind: 250 | 251; state: Float64Array },
) {
  const p = b.plant!,
    a = p.warrant
  const homes = 'homes' in client,
    opening = 'factory' in client
  const name = opening
    ? client.factory
    : 'utility' in client
      ? client.utility
      : undefined
  const project = opening
    ? b.factoryProjects?.find((x) => x.name === name)
    : undefined
  const x = name !== undefined ? b.businesses?.[name] : undefined
  const holder = opening
    ? project
    : x &&
        jobFields.state(x) !== '閉鎖' &&
        !x.arrears &&
        (branchFacts.earningsTrend(x) ?? 0) > 0
      ? x
      : undefined
  const owners: Business[] = opening
    ? Object.values(b.businesses ?? {})
    : x
      ? [x]
      : []
  const groups = homes ? (b.households?.groups ?? []) : []
  const funds = holder
    ? [
        f,
        ...Object.values(w.factions).filter(
          (other) => other !== f && !other.mergedInto && other.budget?.finance,
        ),
      ]
    : []
  const credit = homes
    ? homeCredit(b, f)
    : name !== undefined && !project?.unbanked
      ? projectCredit(b, f, name, opening)
      : 0
  const rows = [
    units,
    b.kit ?? 0,
    p.stock[material],
    p.salePrice?.[material] || p.price[material],
    p.buildGrant ?? 0,
    a?.works ?? 0,
    a?.civil ?? 0,
    +homes,
    credit,
    projectShare,
    funds.length,
    p.used[material],
    p.privateOrders ?? 0,
    p.publicOrders ?? 0,
    b.infrastructure?.worksPaid ?? 0,
    0,
    0,
    0,
    0,
    0,
  ]
  for (const g of groups) rows.push(g.savings, g.spent, 1, 0)
  for (const o of owners)
    rows.push(
      o.reserves,
      branchFacts.capacity(o) ?? 0,
      +(jobFields.state(o) === '稼働' && !o.arrears),
      0,
    )
  for (const fund of funds)
    rows.push(
      fund.budget?.finance?.cash ?? 0,
      fund.budget?.trend ?? 0,
      // Domestic investors must first supply the bank's funding gap.
      fund === f
        ? Math.max(0, (f.bank?.cash ?? 0) - 0.22 * (f.bank?.deposits ?? 0))
        : +welcome(w, fund, f),
      0,
    )
  const offset = 1 + (progress?.state.length ?? 0)
  const out = live.ledger(253, offset + rows.length, (data) => {
    data[0] = progress?.kind ?? 0
    if (progress) data.set(progress.state, 1)
    data.set(rows, offset)
  })
  if (progress) progress.state.set(out.subarray(1, offset))
  const d = out.subarray(offset)
  if (d[15] > 0) {
    b.kit! -= d[15]
    if (!(b.kit! > 1e-9)) b.kit = undefined
  }
  if (!(units > 0 && d[16] > 0)) return d[19]
  let i = 23
  for (const g of groups) {
    g.savings -= d[i]
    i += 4
  }
  for (const o of owners) {
    const paid = d[i]
    i += 4
    if (d[8] > 0) {
      o.reserves -= paid
      o.reinvested = (o.reinvested ?? 0) + paid
    }
  }
  const fraction = d[19],
    loan = d[17]
  if (loan > 0) {
    if (homes) borrowForHomes(b, f, loan)
    else borrowForProject(b, f, name!, loan)
  }
  if (holder)
    for (const fund of funds) {
      const paid = d[i]
      i += 4
      if (paid > 0) {
        fund.budget!.finance!.cash -= paid
        const held = (holder.outside ??= {})
        held[fund.id] = (held[fund.id] ?? 0) + paid
      }
    }
  if (d[18] > 0) {
    a!.civil = d[6]
    p.buildGrant = d[4]
    p.publicOrders = d[13]
  }
  p.privateOrders = d[12]
  if (b.infrastructure) b.infrastructure.worksPaid = d[14]
  p.stock[material] = d[2]
  p.used[material] = d[11]
  return fraction
}
