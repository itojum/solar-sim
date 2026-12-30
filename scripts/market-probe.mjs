import { decisions } from './world-probe.mjs'
// Install reference observations only in the offline recorder's Vite bundle.
// Every anchor must be unique so an upstream refactor cannot silently move it.
export function marketProbe() {
  const anchors = {
    'ground.ts': [
      [
        'if (!transfer) move(from, i, -amount)',
        'probe.groundDispatch?.(from,to,i,amount,price,cost,days,q.duty)',
      ],
      ['if (transfer) {\n        parcel.escrow = transfer.debit', 'probe.truck?.(parcel)'],
      ['if (transfer) transfer.receive(to, i)', 'probe.groundReceipt?.()'],
      ['        q.duty,\n        transfer,\n      )', 'probe.arrived?.()', true],
      [
        'let received = 0',
        'if(from&&to)probe.truckReceipt?.(from,to,parcel,load,deliverable)',
      ],
      [
        'acceptOrder(w, parcel, received, parcel.manifest)',
        'if(from&&to)probe.arrived?.()',
      ],
      [
        'const amount = ordinary > full ? volume : Math.min(volume, (ordinary + extra) / unit)',
        'probe.decision?.(12,[free,order.left,exportLimit(from,i,price),limit,contractLimit,room,cash,terms?Infinity:order.budget,offer?.limit??0,...q.pricing],[amount,price])',
        true,
      ],
    ],
    'credit.ts': [],
    'strategy.ts': [],
    'haul.ts': [],
    'dutyPolicy.ts': [],
    'orbit/index.ts': [],
    'commerce.ts': [
      [
        'const prior = from.merchants ?? 0',
        'probe.arriving?.(from,to,c,seller,success,fixed,s.route?s.route.arrive-(c.loadedDay??s.route.depart):0)',
      ],
      [
        'closePurchase(w, from, c, (from.merchants ?? 0) - prior)',
        'probe.arrived?.()',
      ],
    ],
    'products.ts': [
      [
        'const competition = 1 + 0.018 * Math.min(rivals, 10)',
        'probe.open?.(b,rivals)',
      ],
      ['desk.settle(b, f)', 'probe.sold?.(b)', true],
    ],
    'process.ts': [
      ['renew(b, names[j], x, value)', 'probe.bill?.(b,x,0,firms[j],0)'],
      ["renew(b, '情報通信', net, value)", 'probe.bill?.(b,net,1,0,0)'],
      ['renew(b, buyerNames[j], x, cost)', 'probe.bill?.(b,x,2,bids[j],0)'],
      [
        'owners[j].reserves += loan - cost',
        'probe.bill?.(b,owners[j],3,robots[j],loan)',
      ],
    ],
    'households.ts': [
      ['const pool = net * 0.41', 'probe.home?.(b,net,service,tax)'],
      ['\n  h.hardship = l.unemployment', 'probe.paid?.(b)', true],
    ],
    'procurement.ts': [
      [
        'treasury.reserves = Math.max(',
        'probe.warrant?.(p,a,treasury.reserves)',
      ],
      [
        'p.warrant = undefined',
        'if(treasury)probe.released?.(p,treasury.reserves)',
      ],
    ],
  }
  const seen = new Set()
  return {
    name: 'market-reference',
    enforce: 'pre',
    transform(source, id) {
      const orbit = id.endsWith('/src/orbit/index.ts')
      const file = orbit ? 'orbit/index.ts' : id.split('/').at(-1)
      if (
        (!orbit && !id.endsWith('/src/sim/' + file)) ||
        !Object.hasOwn(anchors, file)
      )
        return
      for (const [anchor, call, after] of anchors[file]) {
        if (source.split(anchor).length !== 2)
          throw Error('決済の記録位置を確認してください ' + anchor)
        source = source.replace(
          anchor,
          after ? anchor + ';' + call : call + ';' + anchor,
        )
      }
      source = decisions(source, file)
      seen.add(file)
      return "import {probe} from '../wasm/market-observe'\n" + source
    },
    buildEnd(error) {
      if (!error && seen.size !== Object.keys(anchors).length)
        throw Error('決済の記録位置が不足しています')
    },
  }
}
