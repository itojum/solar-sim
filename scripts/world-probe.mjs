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
    case 'credit.ts':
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
        'f,old,fresh',
        `
    const input=[old?.rate??0,old?.balance??0,old?.term??16,fresh.rate,fresh.balance,fresh.term??0]
    const loan=ref_draw(...arguments)
    if(old)probe.decision(11,input,[loan.balance,loan.principal,loan.rate,loan.term??16])
    return loan`,
      )
      wrap(
        'serviceFirm',
        'x,l,bank',
        `
    const input=[x.reserves,l.balance,l.rate,l.principal,l.term??(l.bridge?4:16),l.missed,l.overdue??-1,+!!l.graceUsed,+!!l.refinanced,x.payroll??0,x.disbursed??0,x.customerFunds??0,x.merchantDue??0,+!!x.arrears,x.capacity??0,x.profit,x.earningsTrend??x.profit,+!!x.badDebt,bank.cash]
    const surplus=ref_serviceFirm(...arguments)
    probe.decision(1,input,[x.reserves,l.balance,l.principal,l.term??(l.bridge?4:16),l.missed,l.overdue,+!!l.graceUsed,+!!l.refinanced,bank.cash,surplus],bank)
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
    probe.decision(2,input,[l.balance,l.missed,bank.cash,+keep,...g.flatMap(v=>[v.savings,v.capitalIncome??0])],bank)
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
    return result`,
      )
      break
    }
    case 'dutyPolicy.ts':
      after(
        'adjustment[i] = Math.max(-base, Math.min(limit(i) - base, next))',
        'probe.decision?.(5,[balance,gdp,dependency[i],demand[i],imports,made,capacity[i],base,unmet,previous,limit(i)],[adjustment[i]])',
      )
      break
    case 'strategy.ts':
      before(
        'return { to, score, purpose }',
        `
     if(Number.isFinite(reachable)) probe.decision?.(6,[...deposits,...need,f.tech.energy,f.tech.life,f.tech.mining,f.tech.navigation??1,+civilian,habitat,f.values.expansion,environment.radiation,environment.activity,environment.temp,+local,f.values.trade,occupied[to]??0,bodies[to].slots,f.values.military,reachable],[score,resources.indexOf(resource)])`,
      )
      break
    case 'haul.ts':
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
      after(
        'let best: Route | null = null',
        'const candidates=probe.decision?[maxDv]:null',
      )
      before(
        '    if (\n      offer &&',
        `
     if(candidates)for(const path of column(w,from,to,depart).offers)
       candidates.push(path.depart,path.arrive-path.depart,+w.local,...path.r1,...endpoint(to,path.arrive).r,...endpoint(from,path.depart).v,...endpoint(to,path.arrive).v)`,
      )
      before(
        '  return best\n}',
        'if(candidates)probe.decision(8,candidates,best?[best.depart,best.arrive,best.dv]:[-1,-1,-1])',
      )
      break
  }
  return source
}
