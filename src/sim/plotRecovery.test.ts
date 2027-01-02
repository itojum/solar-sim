import { expect, it } from "vitest";
import { productionMonth } from "./accounts";
import { closeCompanies, spinOff } from "./companies";
import { openBank } from "./credit";
import { coldWorld, step } from "./index";
import { closePlots } from "./plots";
import { layOutWorld } from "./shapes";
import type { World } from "./types";

function steelworks() {
  const w = coldWorld(0);
  for (let i = 0; i < 30; i++) step(w);
  const b = w.bases.b0;
  b.businesses!.製鋼所 = {
    state: "稼働",
    rate: 1,
    reason: "",
    losses: 0,
    capitalBase: 100000,
    capacity: 100000,
    reserves: 1e7,
    profit: 1e5,
    revenue: 2e5,
  };
  b.plant!.made[15] = 1;
  b.plant!.stock[15] = 0;
  w.day += 30;
  return w;
}

it("同じ製鋼所で個社の債務不履行と全域停電を対照と比較する", () => {
  const initial = steelworks();
  const home = initial.bases.b0;
  closePlots(initial);
  home.plots!.製鋼所.streak = 12;
  const firm = spinOff(initial, home, "製鋼所")!;
  // All three start one loss away from a suspension of the same three lots.
  firm.branches[0].losses = 5;
  function run(mode: "対照" | "個社破綻" | "全域停電") {
    const w = structuredClone(initial);
    const b = w.bases.b0;
    w.day += 30;
    if (mode === "個社破綻") w.companies![firm.id].defaulted = w.day;
    closePlots(w);
    closeCompanies(w);
    w.day += 30;
    if (mode === "全域停電")
      for (const site of Object.values(w.bases)) site.stock.energy = 0;
    productionMonth(w);
    const p = b.plant!;
    return {
      active: b.plots!.製鋼所.active,
      output: p.made[15],
      empty: p.stock[15] === 0,
      price: p.price[15],
      workers: b.businesses!.製鋼所.workers!,
      boarded: b.evacuationBoardings ?? 0,
    };
  }
  const control = run("対照"),
    failed = run("個社破綻"),
    outage = run("全域停電");
  expect(control).toMatchObject({ active: 1, empty: false, boarded: 0 });
  expect(failed).toMatchObject({ active: 0.7, empty: false, boarded: 0 });
  expect(outage).toMatchObject({
    active: 1,
    output: 0,
    empty: true,
    boarded: 0,
  });
  expect(failed.output).toBeGreaterThan(0);
  expect(failed.output).toBeLessThan(control.output);
  expect(failed.workers).toBeGreaterThan(0);
  expect(failed.workers).toBeLessThan(control.workers);
  expect(outage.workers).toBeGreaterThan(0);
  expect(failed.price).toBeGreaterThan(control.price);
  expect(outage.price).toBeGreaterThan(control.price);
});

it("区画が未作成の世界に区画を設けても設備・雇用・現金・在庫・債権債務を増減させない", () => {
  const initial = steelworks();
  const home = initial.bases.b0;
  const bank = openBank();
  initial.factions[home.ownerId].bank = bank;
  bank.cash = 40;
  bank.loans = 60;
  bank.deposits = 90;
  bank.equity = 10;
  bank.book.push({
    name: "製鋼所",
    base: home.id,
    balance: 60,
    principal: 60,
    rate: 0.1,
    stake: 0,
    age: 1,
    missed: 0,
  });
  home.businesses!.製鋼所.workers = 100;
  home.plant!.stock[15] = 123;
  for (const b of Object.values(initial.bases)) delete b.plots;
  // Per-site and per-creditor equality also rules out offsetting transfers.
  function balances(w: World) {
    return JSON.parse(
      JSON.stringify({
        sites: Object.values(w.bases).map((b) => ({
          id: b.id,
          population: b.population,
          equipment: b.equipment,
          factories: b.factories,
          businesses: b.businesses,
          stock: b.stock,
          products: b.plant?.stock,
        })),
        finances: Object.values(w.factions).map((f) => ({
          id: f.id,
          bank: f.bank,
          budget: f.budget,
        })),
      }),
    );
  }
  const before = balances(initial);
  const loaded: World = JSON.parse(JSON.stringify(initial));
  layOutWorld(loaded);
  closePlots(loaded);
  expect(balances(loaded)).toEqual(before);
  const p = loaded.bases.b0.plots!.製鋼所;
  expect(p.pledged).toBe(60);
  expect(p.lots).toMatchObject([{ owner: "", units: 10 }]);
  expect(p.book).toBe(100000);
  const first = structuredClone(p);
  closePlots(loaded);
  expect(p).toEqual(first);
  expect(balances(loaded)).toEqual(before);
});
