const std = @import("std");

// Columns use the same product indices as Plant. No allocator, pointers into
// the world, or persistent state between calls.
const Column = [40]f64;
const Prices = extern struct {
    base: Column,
    cost: Column,
    basis: Column,
    stock_ratio: Column,
    own_ratio: Column,
    shortage: Column,
    anchor: Column,
    pressure: Column,
    own_pressure: Column,
};
var prices: Prices = undefined;

export fn priceBuffer() *Prices {
    return &prices;
}

fn operatingAnchor(base: f64, cost: f64, basis: f64) f64 {
    return 0.28 * base + 0.48 * cost + 0.24 * basis;
}

fn stockPressure(ratio: f64, shortage: f64) f64 {
    return std.math.clamp(1.82 / (0.4 + ratio) + 1.5 * shortage, 0.38, 5);
}

export fn priceBatch(first: u32, end: u32) bool {
    if (first > end or end > prices.base.len) return false;
    for (first..end) |i| {
        const p = &prices;
        p.anchor[i] = operatingAnchor(p.base[i], p.cost[i], p.basis[i]);
        p.pressure[i] = stockPressure(p.stock_ratio[i], p.shortage[i]);
        p.own_pressure[i] = stockPressure(p.own_ratio[i], p.shortage[i]);
        if (!std.math.isFinite(p.anchor[i]) or !std.math.isFinite(p.pressure[i]) or
            !std.math.isFinite(p.own_pressure[i])) return false;
    }
    return true;
}

test "empty, full, invalid ranges and non-finite result" {
    prices = std.mem.zeroes(Prices);
    try std.testing.expect(priceBatch(0, 0));
    try std.testing.expect(priceBatch(0, 40));
    try std.testing.expect(!priceBatch(5, 4));
    try std.testing.expect(!priceBatch(0, 41));
    prices.cost[39] = std.math.nan(f64);
    try std.testing.expect(!priceBatch(5, 40));
}

test "price weights and both pressure limits" {
    try std.testing.expectEqual(28.0 + 48.0 + 6.0, operatingAnchor(100, 100, 25));
    try std.testing.expectEqual(5.0, stockPressure(0, 1));
    try std.testing.expectEqual(0.38, stockPressure(10, 0));
    try std.testing.expectApproxEqAbs(1.3, stockPressure(1, 0), 1e-14);
}

// Ordinary monthly closes only. Opening inventories are still seeded by TS.
const Demand = extern struct {
    baseline: Column,
    observed: Column,
    previous: Column,
    committed: Column,
    replacements: Column,
    minimum: Column,
    months: Column,
    pantry: Column,
    cargo: Column,
    trend: Column,
    estimate: Column,
    target: Column,
};
var demand: Demand = undefined;

export fn demandBuffer() *Demand {
    return &demand;
}

export fn demandBatch(first: u32, end: u32) bool {
    const d = &demand;
    if (first > end or end > d.baseline.len) return false;
    for (first..end) |i| {
        const base = d.baseline[i];
        const previous = if (d.previous[i] == 0) base else d.previous[i];
        if (!std.math.isFinite(d.observed[i])) return false;
        const trend = previous + 0.32 * (@max(0, d.observed[i]) - previous);
        const forecast = 0.7 * base + 0.3 * std.math.clamp(trend, 0.5 * base, 2 * base);
        const local = if (i < 5) forecast else @max(d.replacements[i], forecast);
        d.trend[i] = trend;
        d.estimate[i] = local + d.committed[i];
        d.target[i] = if (i < 5) 0 else @max(local, d.minimum[i]) * d.months[i] +
            d.committed[i] + d.pantry[i] + d.cargo[i];
        if (!std.math.isFinite(trend) or !std.math.isFinite(d.estimate[i]) or
            !std.math.isFinite(d.target[i])) return false;
    }
    return true;
}

// Only process lines are independent here. Freight follows physical inputs
// and is posted separately, after the upstream line has mixed its output.
const Costs = extern struct {
    enabled: Column,
    price: Column,
    materials: Column,
    energy: Column,
    digging: Column,
    level: Column,
    grade: Column,
    payroll_rate: Column,
    paid: Column,
    unmanned: Column,
    damage: Column,
    maintenance_paid: Column,
    hazard: Column,
    cluster: Column,
    spoilage: Column,
    total: Column,
};
var costs: Costs = undefined;

export fn costBuffer() *Costs {
    return &costs;
}

export fn costBatch(first: u32, end: u32) bool {
    const c = &costs;
    if (first > end or end > c.price.len) return false;
    for (first..end) |i| {
        if (c.enabled[i] == 0) continue;
        if (i < 5 or !(c.price[i] > 0)) return false;
        const machinery = 1 + 0.055 * (c.level[i] - 1);
        const factor = c.price[i] * c.digging[i] / machinery;
        const paid = c.paid[i] != 0;
        const labor = if (paid)
            c.payroll_rate[i] * c.price[i] * c.digging[i]
        else
            factor * @as(f64, if (c.unmanned[i] != 0) 0.012 else 0.069) / (1 + 0.18 * (c.grade[i] - 1));
        const maintenance = factor * 0.031 * (1 + 2 * c.damage[i] + (1 - c.maintenance_paid[i]));
        const depreciation = factor * 0.034 * (1 + 0.05 * (c.grade[i] - 1));
        const processing = factor * @as(f64, if (c.hazard[i] != 0) 0.041 else 0.027) * (1 - 0.35 * c.cluster[i]);
        const loss_rate = std.math.clamp((0.025 + 0.16 * c.damage[i] + 0.5 * c.spoilage[i]) / machinery, 0, 0.4);
        const direct = c.materials[i] + c.energy[i] + labor + maintenance + depreciation + processing;
        const exposed = if (paid) direct - labor else direct;
        const total = direct + exposed * loss_rate / (1 - loss_rate);
        if (!std.math.isFinite(total)) return false;
        c.total[i] = std.math.clamp(total, 0.001, c.price[i] * 1e6);
    }
    return true;
}

test "trend excludes contracts, reserve covers one shipment" {
    demand = std.mem.zeroes(Demand);
    demand.baseline[5] = 10;
    demand.observed[5] = 35;
    demand.committed[5] = 2;
    demand.months[5] = 3;
    demand.minimum[5] = 15;
    try std.testing.expect(demandBatch(0, 40));
    try std.testing.expectEqual(18.0, demand.trend[5]);
    try std.testing.expectApproxEqAbs(14.4, demand.estimate[5], 1e-12);
    try std.testing.expectEqual(47.0, demand.target[5]);
    try std.testing.expect(!demandBatch(0, 41));
}

test "paid labor is excluded from loss and inactive lines are untouched" {
    costs = std.mem.zeroes(Costs);
    costs.enabled[5] = 1;
    costs.price[5] = 100;
    costs.digging[5] = 1;
    costs.level[5] = 1;
    costs.grade[5] = 1;
    costs.maintenance_paid[5] = 1;
    costs.paid[5] = 1;
    costs.payroll_rate[5] = 0.5;
    costs.total[6] = 77;
    try std.testing.expect(costBatch(5, 40));
    try std.testing.expectApproxEqAbs(50.0 + 9.2 / 0.975, costs.total[5], 1e-12);
    try std.testing.expectEqual(77.0, costs.total[6]);
    costs.energy[5] = std.math.inf(f64);
    try std.testing.expect(!costBatch(5, 40));
}
