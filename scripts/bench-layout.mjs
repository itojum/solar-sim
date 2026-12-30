// 固定レイアウトのレコードでフィールド順だけが変わった場合を区別する。
// 拠点間の順序、配列、その他の辞書の列挙順はシミュレーションに影響しうるので保つ。
export function orderedLayout(world) {
  const ordered = (record) =>
    Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    )
  const bases = { ...world.bases }
  for (const [id, b] of Object.entries(world.bases)) {
    const site = ordered(b)
    if (b.plots) {
      site.plots = { ...b.plots }
      for (const [name, plot] of Object.entries(b.plots)) {
        const row = ordered(plot)
        row.lots = plot.lots.map(ordered)
        site.plots[name] = row
      }
    }
    if (b.academy) site.academy = ordered(b.academy)
    if (b.households) {
      site.households = ordered(b.households)
      site.households.groups = b.households.groups.map(ordered)
    }
    if (b.plant) site.plant = ordered(b.plant)
    if (b.demography) site.demography = ordered(b.demography)
    if (b.institutions) site.institutions = ordered(b.institutions)
    if (b.enterpriseStock) site.enterpriseStock = ordered(b.enterpriseStock)
    if (b.serviceMarket) {
      site.serviceMarket = { ...b.serviceMarket }
      for (const [name, market] of Object.entries(b.serviceMarket)) {
        const row = ordered(market)
        if (market.clients) row.clients = ordered(market.clients)
        site.serviceMarket[name] = row
      }
    }
    bases[id] = site
  }
  const factions = { ...world.factions }
  for (const [id, f] of Object.entries(world.factions)) {
    const nation = ordered(f)
    if (f.knowledge) nation.knowledge = ordered(f.knowledge)
    if (f.bank?.book) nation.bank = { ...f.bank, book: f.bank.book.map(ordered) }
    factions[id] = nation
  }
  const copy = { ...ordered(world), bases, factions }
  if (world.ships) {
    copy.ships = { ...world.ships }
    for (const [id, ship] of Object.entries(world.ships))
      copy.ships[id] = ordered(ship)
  }
  if (world.agreements) {
    copy.agreements = { ...world.agreements }
    for (const [route, contract] of Object.entries(world.agreements))
      copy.agreements[route] = ordered(contract)
  }
  return copy
}
