// Instrument the reference bundle only. Keep the real routines in scope,
// including their early returns, and fail closed if a hook moves.
export function decisions(source, file) {
  const replace = (anchor, code) => {
    if (source.split(anchor).length !== 2)
      throw Error(file + ' の記録位置が不正です ' + anchor)
    source = source.replace(anchor, () => code)
  }
  const before = (a, c) => replace(a, c + ';\n' + a)
  const after = (a, c) => replace(a, a + ';\n' + c + ';')
  function wrap(name, args, code) {
    replace(
      'function ' + name + '(',
      'function ' +
        name +
        '(' +
        args +
        '){if(!probe.decision)return ref_' +
        name +
        '(...arguments);' +
        code +
        '}\nfunction ref_' +
        name +
        '(',
    )
  }
  switch (file) {
    case 'ground.ts':
      const pricing =
        '[ask,freight,yieldRatio,order.bid,grade,duty,terms&&!terms.reprice?terms.unitPrice:-1]'
      replace(
        'return { supply, order, days, freight, price, unit, landed, assessed, duty, net }',
        'return { supply, order, days, freight, price, unit, landed, assessed, duty, net, pricing:' +
          pricing +
          ' }',
      )
      before('reuse.supply = supply', 'reuse.pricing=' + pricing)
      replace(
        'function rank<T>(',
        `
      function rank(rows,compare,start=0,end=rows.length){
        if(!probe.decision||end-start<2)return ref_rank(rows,compare,start,end)
        const original=rows.slice(start,end)
        const ids=new Map(original.map((q,i)=>[q,i]))
        const port=q=>compare===byAsk?'':(compare===byCost?q.supply:q.order).depot.b.id
        const ports=new Map([...new Set(original.map(port))].sort().map((id,i)=>[id,i]))
        const keys=original.flatMap(q=>compare===byAsk?[q.ask,0,0]:[compare===byCost?q.assessed:-q.net,q.days,ports.get(port(q))])
        ref_rank(rows,compare,start,end)
        probe.decision(13,keys,rows.slice(start,end).map(q=>ids.get(q)))
      }
      function ref_rank<T>(`,
      )
      break
    case 'credit.ts':
      wrap(
        'purchaseLimit',
        'f,b,bank,old,importing',
        `
      const limit=ref_purchaseLimit(...arguments)
      const credit=b.merchantCredit
      probe.decision(14,[bank.cash,bank.deposits,idleFunds(f),bank.equity,bank.loans,bank.stress,
        +!!(old?.missed||old?.imports?.[0]?.late),old?.balance??0,old?.merchant??0,
        +(importing&&!!b.office?.last),b.office?.last?.sales??0,old?.imports?.reduce((v,d)=>v+d.amount,0)??0,
        +!!bank.crisis,+(credit?.owner===b.ownerId),credit?.repaid??0],[limit],bank)
      return limit`,
      )
      after(
        'const { cash, loans, funding } = bank',
        'probe.decision?.(16,[cash,loans,funding??0],[],bank)',
      )
      after(
        'Object.assign(bank, { cash, loans, funding })',
        'probe.decision?.(15,[],[bank.cash,bank.loans,bank.funding??0],bank)',
      )

      wrap(
        'lend',
        'f,amount',
        `
    const bank=f.bank
    const input=[bank.cash,bank.deposits,bank.loans,bank.funding??0,idleFunds(f),amount]
    ref_lend(...arguments)
    probe.decision(10,input,[bank.cash,bank.loans,bank.funding??0],bank)`,
      )
      wrap(
        'draw',
        'f,old,name,base,amount,terms',
        `
    const input=[old?.rate??0,old?.balance??0,old?.term??16,f.bank.rate,amount,terms.term??0]
    const loan=ref_draw(...arguments)
    if(!old)input[2]=loan.term??16
    probe.decision(11,input,[loan.balance,loan.principal,loan.rate,loan.term??16],undefined,loan)
    return loan`,
      )
      wrap(
        'serviceFirm',
        'x,l,bank',
        `
    const input=[x.reserves,l.balance,l.rate,l.principal,l.term??(l.bridge?4:16),l.missed,l.overdue??-1,+!!l.graceUsed,+!!l.refinanced,x.payroll??0,x.disbursed??0,x.customerFunds??0,x.merchantDue??0,+!!x.arrears,x.capacity??0,x.profit,x.earningsTrend??x.profit,+!!x.badDebt,bank.cash]
    const surplus=ref_serviceFirm(...arguments)
    probe.decision(1,input,[x.reserves,l.balance,l.principal,l.term??(l.bridge?4:16),l.missed,l.overdue,+!!l.graceUsed,+!!l.refinanced,bank.cash,surplus],bank,l)
    return surplus`,
      )
      wrap(
        'repayHomes',
        'b,l,bank',
        `
    const g=b?.households?.groups
    if(!g||b.status==='abandoned')return ref_repayHomes(...arguments)
    const input=[l.balance,l.rate,l.principal,l.missed,bank.cash,...g.flatMap(v=>[v.savings,v.spent,v.capitalIncome??0])]
    const keep=ref_repayHomes(...arguments)
    probe.decision(2,input,[l.balance,l.missed,bank.cash,+keep,...g.flatMap(v=>[v.savings,v.capitalIncome??0])],bank,l)
    return keep`,
      )
      break
    case 'commerce.ts': {
      const ship = 'add(from, item, -quantity)'
      if (source.split(ship).length !== 6) throw Error('出荷位置が変わりました')
      source = source.replaceAll(
        ship,
        'probe.dispatch?.(from,to,contract);' + ship,
      )
      const sort = 'options.sort((a, b) => b[0].offer.score - a[0].offer.score)'
      replace(
        sort,
        `
     const original=probe.decision?options.slice():null
     ${sort}
     if(original?.length){
       const ids=new Map(original.map((b,i)=>[b,i]))
       probe.decision(7,original.map(b=>b[0].offer.score),options.map(b=>ids.get(b)))
     }`,
      )
      wrap(
        'lot',
        'w,order,days,pending,budget',
        `
    const expected=ref_lot(...arguments)
    const {from,to,item}=order, f=w.factions[from.ownerId], p=to.plant
    const terms=order.convoy?order.convoy.renewal:agreement(w,from,to,item)
    const free=shippingStock(w,from,item)
    probe.decision(3,[order.quantity,days,pending,budget,askPrice(from,item),
      terms?free:exportable(w,from,to,item,free),maxQuantity(f,item),maxQuantity(f,item,hulls[0]),
      order.resale?.quantity??-1,+(from.id===order.resale?.outlet),displaced(to,item),+processedInput(item),
      processedInput(item)?storeGoal(to,item):p.target[item],stock(to,item),p.used[item],p.made[item],
      shortage(to,item,pending),terms?.quantity??Infinity,+!!order.convoy,order.dockBid??0,
      order.dockBid?dockGap(to,item,pending):0,order.dockBid?importRoom(w,to):0,+(order.maxLanded!==undefined)],[expected])
    return expected`,
      )
      wrap(
        'makeContract',
        'w,from,to,item,quantity,expenses,days,risk,terms,quote',
        `
    const result=ref_makeContract(...arguments)
    const p=from.plant
    probe.decision(4,[askPrice(from,item),quantity,expenses,retention(item,days),risk,
      quote?.resale?.bid??quote?.dockBid??bidPrice(to,item),relativeGrade(from,to,item),
      tariff(w,from.ownerId,to.ownerId,item),terms&&!terms.reprice?terms.unitPrice:-1,quote?.maxLanded??-1,
      p.unitCost?.[item]??p.price[item],p.embeddedFreight?.[item]??p.stockFreight?.[item]??0],
      result?[result.unitPrice,result.procurement,result.cost,result.upstreamFreightCr]:[0,0,0,0])
    probe.quote(result)
    return result`,
      )
      break
    }
    case 'dutyPolicy.ts':
      after(
        'adjustment[i] = Math.max(-base, Math.min(limit(i) - base, next))',
        'probe.decision?.(5,[balance,gdp,dependency[i],demand[i],imports,made,capacity[i],base,unmet,previous,limit(i)],[adjustment[i]],undefined,f,i)',
      )
      break
    case 'strategy.ts':
      replace('return destinations', 'const ordered=destinations')
      after(
        '.sort((a, b) => b.score - a.score)',
        `
        if(ordered.length && ordered.every(row=>Number.isFinite(row.score)))probe.decision?.(19,[ordered.length],ordered.map(row=>destinations.indexOf(row.to)))
        return ordered`,
      )
      before(
        'return { to, score, purpose }',
        `
     if(Number.isFinite(reachable)) probe.decision?.(6,[...deposits,...need,f.tech.energy,f.tech.life,f.tech.mining,f.tech.navigation??1,+civilian,habitat,f.values.expansion,environment.radiation,environment.activity,environment.temp,+local,f.values.trade,occupied[to]??0,bodies[to].slots,f.values.military,reachable],[score,resources.indexOf(resource)])`,
      )
      break
    case 'haul.ts':
      replace('return freightRoute(', 'const bestRoute=freightRoute(')
      after(
        '    f.tech.navigation,\n  )',
        `
        probe.freight?.(a.bodyId,b.bodyId,[w.day,local.tech.propulsion,level,cruiseLimit(level),a.ring||a.kind==='station'?0:escapeSpeed(a.bodyId),f.tech.navigation??1,dvLimit(local),local!==f?dvLimit(f):0],bestRoute?[bestRoute.depart,bestRoute.arrive,bestRoute.dv]:[-1,-1,-1])
        return bestRoute`,
      )
      after(
        'let chosen: FreightPlan | null = null',
        'const quotes=probe.decision?[]:null',
      )
      before(
        'if (total < best) {',
        'quotes?.push([p,value(p.cost,price),p.crewCr,p.depotCr,+!!detour,missedBackhaul,p.freighter.assetCr,p.returnRoute.arrive-back.arrive])',
      )
      before(
        'return chosen',
        'if(quotes?.length)probe.decision(9,quotes.flatMap(q=>q.slice(1)),[quotes.findIndex(q=>q[0]===chosen),best])',
      )
      break
    case 'orbit/index.ts':
      before('  return best\n}', 'probe.route?.(from,to,day,maxDv,best)')
      break
  }
  return source
}
