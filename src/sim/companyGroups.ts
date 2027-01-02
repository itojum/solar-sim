import { workshop } from "./ownerStock";
import { allowed, note, type Company } from "./companies";
import { companyBudget } from "./companyCapital";
import { subscribeCompany } from "./companyGrowth";
import { factoryItems } from "./factories";
import { processRecipe } from "./products";
import type { World } from "./types";

// null records an exit. Older saves only have the permanent spin-off history.
function membership(f: Company) {
  if (f.group !== undefined) return f.group;
  if (f.parentCompany)
    return { parent: f.parentCompany, since: f.founded ?? 0, equity: false };
}

export function groupRoot(w: World, f: Company) {
  let root = f;
  const visited = new Set<string>();
  for (;;) {
    const link = membership(root);
    if (!link) return root;
    if (visited.has(root.id)) return f;
    visited.add(root.id);
    const parent = w.companies?.[link.parent];
    if (
      !parent ||
      parent.closed ||
      (link.equity && root.stake?.holder !== parent.id)
    )
      return root;
    root = parent;
  }
}

// Before a full takeover, see whether a dividend claim alone can pay for
// the rescue. No assets or liabilities leave the operating company.
export function reviewGroups(w: World, live: Company[], annual: boolean) {
  let buyers: Map<string, Company[]> | undefined;
  for (const f of live) {
    if (f.closed) continue;
    const link = membership(f);
    const home = w.bases[f.home];
    if (link) {
      const parent = w.companies?.[link.parent];
      if (
        !parent ||
        parent.closed ||
        (link.equity && f.stake?.holder !== parent.id)
      ) {
        f.group = null;
        note(w, f, home, "提携終了によりグループから独立");
        continue;
      }
      if (
        !annual ||
        w.day - link.since < 5 * 360 ||
        f.debt ||
        f.reports?.flows.length !== 12 ||
        !f.reports.flows.every((row) => row[2] > 0)
      )
        continue;
      const price = link.equity ? f.stake!.paid : 0;
      if (companyBudget(f) < price + f.capital * 0.25) continue;
      if (link.equity) {
        if (!allowed(w, parent, home) || parent.invested < price) continue;
        f.cash -= price;
        parent.cash += price;
        parent.invested -= price;
        delete f.stake;
        note(w, parent, home, (f.identity?.name ?? f.id) + "の持分を売却");
      }
      f.group = null;
      note(w, f, home, (price ? "持分を買い戻し、" : "") + "グループから独立");
      continue;
    }
    if (
      f.stake ||
      f.overdue ||
      f.defaulted ||
      !f.branches.some((r) => r.losses >= 6)
    )
      continue;
    const flows = f.reports?.flows;
    const price = f.capital * 0.1;
    if (
      !flows ||
      flows.length !== 12 ||
      !(price > 0) ||
      flows.reduce((sum, row) => sum + row[2], 0) * 0.1 * 10 <= price
    )
      continue;
    if (!buyers) {
      buyers = new Map();
      for (const buyer of live) {
        if (!(companyBudget(buyer) > 0)) continue;
        const list = buyers.get(buyer.country) ?? [];
        list.push(buyer);
        buyers.set(buyer.country, list);
      }
    }
    for (const buyer of buyers.get(f.country) ?? []) {
      if (
        companyBudget(buyer) < price ||
        groupRoot(w, buyer) === f ||
        !subscribeCompany(w, buyer, f, price)
      )
        continue;
      f.group = { parent: buyer.id, since: w.day, equity: true };
      note(
        w,
        f,
        home,
        (buyer.identity?.name ?? buyer.id) + "の出資を受けグループに参加",
      );
      break;
    }
  }
}

// Ground orders are pooled by site. Derive input interests from active
// production lines once per clearing, never by scanning firms per quote.
export function groupInputs(w: World) {
  const groups = new Map<string, string>();
  for (const id in w.companies) {
    const f = w.companies[id];
    if (f.closed || !membership(f)) continue;
    const root = groupRoot(w, f);
    if (root === f) continue;
    groups.set(id, root.id);
    groups.set(root.id, root.id);
  }
  if (!groups.size) return;
  const inputs = new Map<string, Map<number, Set<string>>>();
  for (const id of groups.keys()) {
    for (const r of w.companies![id].branches) {
      const plot = w.bases[r.base]?.plots?.[r.name];
      if (!plot?.lots.some((l) => l.owner === id && !l.stopped && l.units > 0))
        continue;
      for (const output of factoryItems(r.name)) {
        if (output < 5) continue;
        for (const [item] of processRecipe(w.bases[r.base], output)) {
          let site = inputs.get(r.base);
          if (!site) inputs.set(r.base, (site = new Map()));
          let firms = site.get(item);
          if (!firms) site.set(item, (firms = new Set()));
          firms.add(id);
        }
      }
    }
  }
  return { groups, inputs };
}

export function groupPreference(
  index: ReturnType<typeof groupInputs>,
  item: number,
  seller: import("./ground").Supply,
  buyer: import("./ground").Request,
) {
  // A combined bid cannot be attributed to a specific site.
  if (!index || seller.nextLot || buyer.nextLot || buyer.resale) return 1;
  const to = buyer.depot.b;
  if (!(to.plant.inputs[item] > 0)) return 1;
  const clients = index.inputs.get(to.id)?.get(item);
  if (!clients) return 1;
  const plot = workshop(seller.depot.b, item);
  if (!plot) return 1;
  let total = 0,
    related = 0;
  for (const lot of plot.lots) {
    if (lot.stopped || !(lot.units > 0)) continue;
    total += lot.units;
    const root = index.groups.get(lot.owner);
    if (!root) continue;
    for (const id of clients) {
      if (id === lot.owner || index.groups.get(id) !== root) continue;
      related += lot.units;
      break;
    }
  }
  return total ? 1 - 0.01 * (related / total) : 1;
}
