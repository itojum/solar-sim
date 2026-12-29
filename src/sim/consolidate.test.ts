import { it, expect } from "vitest";
import { createWorld, resources } from "./index";
import {
  equipmentUpkeep,
  maintenanceUnits,
  operateFacilities,
  nextInvestment,
} from "./facilities";
import { refresh } from "./economy";
import { jobUnits } from "./building";

it("contracts vacant housing with unpaid upkeep, then requires new materials to expand", () => {
  const w = createWorld(168),
    b = w.bases.b0,
    f = w.factions[b.ownerId];
  b.population = Math.floor(b.capacity / 500);
  const n = b.population;
  b.visitors = 3;
  b.waiting = 2;
  b.stock.energy = 0;
  b.maintenancePaid = 0;
  const initial = maintenanceUnits(b);
  const yard = equipmentUpkeep(b, 5),
    power = equipmentUpkeep(b, 2);
  for (let m = 0; m < 90; m++) {
    w.day += 30;
    operateFacilities(w, b, f, false);
  }
  expect(b.population).toBe(n);
  expect(b.capacity).toBeGreaterThanOrEqual(n + 5);
  expect(b.capacity).toBeLessThanOrEqual(2 * n);
  expect(maintenanceUnits(b)).toBeLessThan(initial);
  expect(equipmentUpkeep(b, 5)).toBeCloseTo(yard);
  expect(equipmentUpkeep(b, 2)).toBeCloseTo(power);
  b.population = b.capacity;
  b.damage = 0;
  b.maintenancePaid = 1;
  refresh(b, f);
  for (const r of resources) b.stock[r] = b.reserves[r];
  const before = b.capacity;
  for (const x of b.facilities) x.level = 5;
  if (b.habitat) b.habitat.level = 5;
  delete b.construction;
  const plan = nextInvestment(b, f)!;
  expect(plan.target).toBe(-1);
  expect(jobUnits(plan)).toBeGreaterThan(0);
  expect(b.capacity).toBe(before);
});

it("retains habitable rooms when damaged housing would otherwise shrink below occupancy", () => {
  const w = createWorld(168),
    b = w.bases.b0,
    f = w.factions[b.ownerId];
  b.population = Math.floor(b.capacity / 2.1);
  b.housing!.condition = 0.6;
  b.maintenancePaid = 0;
  const before = b.capacity;
  operateFacilities(w, b, f, false);
  expect(b.capacity).toBe(before);
});
