import { it, expect } from "vitest";
import { createWorld, step, intervene, type Ship } from "./index";
import {
  institutions,
  reportLoss,
  underwriting,
  accounts,
} from "./institutions";
import { initKnowledge, requirements, research, studyCost } from "./technology";
import { paths } from "../data/technology";
it("only loses knowledge after sustained withdrawal, allowing restoration without losing installed equipment", () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    b = w.bases.b0;
  for (let i = 0; i < 30; i++) step(w);
  const k = initKnowledge(f);
  k.count.life = 7;
  k.levels.life = f.tech.life = 2;
  k.count.energy = 7;
  k.levels.energy = f.tech.energy = 2;
  const total = () => Object.values(k.count).reduce((a, c) => a + c);
  const initial = total();
  const before = JSON.stringify(b.equipment);
  f.budget!.researchLimit = 0;
  b.academy!.power = 0;
  for (let i = 0; i < 120; i++) research(w, f, [b]);
  expect(k.lost ?? 0).toBe(0);
  f.budget!.researchLimit = 1e8;
  for (let i = 0; i < 70; i++) research(w, f, [b]);
  expect(k.shortfall).toBe(0);
  f.budget!.researchLimit = 0;
  for (let i = 0; i < 181; i++) research(w, f, [b]);
  expect(k.lost).toBe(1);
  expect(total()).toBe(initial - 1);
  expect(JSON.stringify(b.equipment)).toBe(before);
  expect(w.chronicle.at(-1)?.text).toContain("失伝");
  expect(requirements(5).faculty).toBeGreaterThan(requirements(3).faculty);
  expect(studyCost(k, paths.life[24])).toBeGreaterThan(100);
});
it("does not finish even after two centuries at normal capacity", () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    b = w.bases.b0;
  for (let i = 0; i < 30; i++) step(w);
  for (let i = 0; i < 2435; i++) {
    w.day += 30;
    research(w, f, [b]);
  }
  const known = Object.values(f.knowledge!.count).reduce((a, c) => a + c);
  expect(known).toBeGreaterThan(50);
  expect(known).toBeLessThan(240);
});
it("pays once from private reserves without restoring a lost ship", () => {
  const w = createWorld(2026),
    b = w.bases.b0;
  for (let i = 0; i < 30; i++) step(w);
  const x = b.businesses!["商業・生活支援"];
  x.arrears = 0;
  b.businesses!["金融・保険"].workers = Math.ceil(b.population * 0.001);
  x.reserves = 1000;
  const s = {
    kind: "cargo",
    originId: b.id,
    ownerId: b.ownerId,
    contract: { procurement: 100 },
    risk: 0.02,
  } as Ship;
  const a = accounts(b);
  underwriting(w, s);
  expect(a.pool).toBeGreaterThan(0);
  expect(x.reserves + a.pool).toBeCloseTo(1000);
  reportLoss(w, s);
  expect(a.claims).toBeCloseTo(a.premiums);
  expect(x.reserves + a.pool).toBeCloseTo(1000);
  expect(s.cover).toBeUndefined();
  expect(a.risk).toBeGreaterThan(0);
});
it("funds credit, limits retraining to available workers and writes off a failed borrower", () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0;
  for (let i = 0; i < 30; i++) step(w);
  const x = b.businesses!["商業・生活支援"],
    y = b.businesses!["教育・職業訓練"];
  Object.assign(x, {
    reserves: 1e6,
    profit: 100,
    state: "稼働",
    arrears: 0,
    subsidy: 0,
  });
  delete b.institutions;
  y.workers = 1000;
  b.labor!.unemployed = 1e5;
  b.businesses = {
    商業・生活支援: x,
    金融・保険: { ...x },
    教育・職業訓練: y,
    工場: { ...x, state: "減産", reserves: 0, capacity: 1e4, losses: 1 },
  };
  const a = accounts(b);
  institutions(w, b, f);
  expect(a.loan?.balance).toBeGreaterThan(0);
  expect(a.cohort?.people).toBe(20);
  expect(a.graduates).toBe(0);
  b.businesses.工場.state = "閉鎖";
  w.day += 180;
  institutions(w, b, f);
  expect(a.defaults).toBeGreaterThan(0);
  expect(a.graduates).toBe(20);
});
it("does not lend again to a firm that defaulted until its profits cover the loss", () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions.f0;
  const base = {
    state: "稼働" as const,
    rate: 1,
    profit: 100,
    reserves: 1e6,
    losses: 0,
    reason: "",
    workers: 1,
    capacity: 1,
  };
  const plant = {
    ...base,
    state: "減産" as "減産" | "閉鎖",
    profit: -1,
    reserves: 0,
    capacity: 1e4,
    losses: 1,
  };
  delete b.institutions;
  b.businesses = { "金融・保険": base, 工場: plant };
  const a = accounts(b);
  institutions(w, b, f);
  const lent = a.loan!.balance;
  // Closing with the loan outstanding writes it off.
  plant.state = "閉鎖";
  institutions(w, b, f);
  expect(a.loan).toBeUndefined();
  expect(b.businesses.工場.badDebt).toBe(lent);
  plant.state = "減産";
  plant.reserves = 0;
  institutions(w, b, f);
  expect(a.loan).toBeUndefined();
  // Earning back less than the loss is not enough.
  plant.profit = 0.6 * lent;
  institutions(w, b, f);
  expect(a.loan).toBeUndefined();
  institutions(w, b, f);
  expect(b.businesses.工場.badDebt).toBeUndefined();
  expect(a.loan?.borrower).toBe("工場");
});
it("holds the research appropriation at zero through annual closings and restores autonomous funding", () => {
  const w = createWorld(2026),
    f = w.factions.f0;
  for (let i = 0; i < 60; i++) step(w);
  intervene(w, { kind: "suspendResearch", target: f.id });
  for (let i = 0; i < 360; i++) step(w);
  expect(f.budget?.researchLimit).toBe(0);
  expect(f.budget?.research).toBe(0);
  expect(f.knowledge?.rate).toBe(0);
  intervene(w, { kind: "restoreResearch", target: f.id });
  for (let i = 0; i < 90; i++) step(w);
  expect(f.budget?.research).toBeGreaterThan(0);
  expect(f.knowledge?.rate).toBeGreaterThan(0);
  expect(w.commands.slice(-2).map((x) => x.kind)).toEqual([
    "suspendResearch",
    "restoreResearch",
  ]);
});

it.each([
  { stale: 80, parts: 0, units: 0 },
  { stale: 160, parts: 0, units: 0 },
  { stale: 1, parts: 1, units: 50 },
  { stale: 160, parts: 0.1, units: 10 },
])(
  "uses live energy when the previous closing held $stale and parts are $parts",
  ({ stale, parts, units }) => {
    const w = createWorld(0);
    for (let day = 0; day < 30; day++) step(w);
    const b = w.bases.b0;
    const f = w.factions[b.ownerId];
    const p = b.plant!;
    f.tech.automation = 5;
    b.businesses!["情報通信"].workers = 100;
    Object.assign(b.academy!, { engineers: 100, force: 50000 });
    b.reserves.energy = 450;
    b.stock.energy = 100;
    p.stock[2] = stale;
    p.stock[24] = parts;
    const inputs = p.inputs.slice();
    const used = p.used.slice();

    institutions(w, b, f);

    expect(accounts(b).computing).toBe(units);
    expect(b.stock.energy).toBe(100 - units * 0.2);
    expect(p.stock[2]).toBe(b.stock.energy);
    expect(p.stock[24]).toBeCloseTo(parts - units * 0.01);
    for (const i of [2, 24]) {
      const amount = units * (i === 2 ? 0.2 : 0.01);
      expect(p.inputs[i] - inputs[i]).toBeCloseTo(amount);
      expect(p.used[i] - used[i]).toBeCloseTo(amount);
    }
  },
);
