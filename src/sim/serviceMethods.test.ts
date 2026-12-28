import { expect, it } from "vitest";
import {
  researchLandscape,
  procedurePay,
  learnProcedures,
  specialistScope,
  throughput,
} from "./serviceMethods";
import type { Base } from "./types";
it("requires funded labs, staff and power to replicate procedures", () => {
  const b = {
    damage: 0,
    stock: { energy: 1 },
    equipment: { 医療: { tools: 3 } },
    businesses: { 医療: { workers: 30 } },
    academy: { force: 1000, power: 5, active: true, spent: 0 },
  } as unknown as Base;
  learnProcedures(b, "医療", 1);
  expect(throughput(b, "医療")).toBe(1);
  b.academy!.spent = 1;
  learnProcedures(b, "医療", 0);
  expect(throughput(b, "医療")).toBe(1);
  learnProcedures(b, "医療", 1);
  expect(throughput(b, "医療")).toBeGreaterThan(1);
  expect(throughput(JSON.parse(JSON.stringify(b)), "医療")).toBe(
    throughput(b, "医療"),
  );
  b.stock.energy = 0;
  expect(throughput(b, "医療")).toBe(1);
});
it("limits specialist bundles to qualified and solvent demand", () => {
  const b = {
    damage: 0,
    stock: { energy: 1 },
    equipment: { 情報通信: { tools: 3, procedures: 4 } },
    academy: { education: 0.5 },
  } as unknown as Base;
  expect(specialistScope(b, "情報通信", 0)).toBe(1);
  expect(specialistScope(b, "情報通信", 0.5)).toBe(1.5);
  expect(specialistScope(b, "介護", 1)).toBe(1);
  b.academy!.education = 0;
  expect(specialistScope(b, "情報通信", 1)).toBe(1);
});
it("reconstructs a bounded technical landscape independently of the running world", () => {
  const sectors = ["医療", "情報通信"];
  const a = researchLandscape(0, sectors);
  expect(researchLandscape(0, sectors)).toEqual(a);
  expect(researchLandscape(1, sectors)).not.toEqual(a);
  expect(a.医療).not.toEqual(a.情報通信);
  expect(a.医療.speed).toBeLessThan(0.0055);
  expect(a.医療.speed).toBeGreaterThanOrEqual(0.00165);
  expect(a.医療.limit).toBeGreaterThanOrEqual(20);
  expect(a.医療.limit).toBeLessThan(135);
});
it("requires power, qualifications and purchasing power for managed work", () => {
  const b = {
    stock: { energy: 1 },
    damage: 0,
    academy: { education: 0.5 },
    equipment: { 情報通信: { tools: 2, procedures: 16 } },
  } as unknown as Base;
  expect(procedurePay(b, "情報通信")).toBeGreaterThan(Math.cbrt(16));
  expect(procedurePay(b, "情報通信")).toBeLessThan(16);
  expect(specialistScope(b, "情報通信", 1)).toBeGreaterThan(4);
  expect(specialistScope(b, "情報通信", 0)).toBe(1);
  b.stock.energy = 0;
  expect(procedurePay(b, "情報通信")).toBe(1);
  expect(specialistScope(b, "情報通信", 1)).toBe(1);
});

it("relearns only the local documented specialty through funded work", () => {
  const b = {
    damage: 0,
    stock: { energy: 1 },
    equipment: { 医療: { tools: 3 } },
    businesses: { 医療: { workers: 30, arrears: 1 } },
    academy: {
      force: 1000,
      power: 5,
      active: true,
      spent: 1,
      archive: { 医療: 3, 情報通信: 20 },
    },
  } as unknown as Base;
  learnProcedures(b, "医療", 1);
  expect(throughput(b, "医療")).toBe(1);
  b.businesses!.医療.arrears = 0;
  learnProcedures(b, "医療", 1);
  expect(throughput(b, "医療")).toBeCloseTo(1.1);
});
