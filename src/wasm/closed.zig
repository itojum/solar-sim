// Bench only. Own the complete production and sales loop, including the
// inventories and prices carried into the next month. No host imports.
const std = @import("std");
const economy = @import("economy.zig");
const Item = extern struct {
    price: f64,
    normal: f64,
    retail: f64,
    decay: f64,
    hazard: f64,
    end: f64,
};
const Column = [40]f64;
const Market = struct {
    r: economy.Region,
    scale: f64,
    sales: f64,
    spending: f64,
};
const Report = extern struct {
    stock: Column,
    price: Column,
    cost: Column,
    basis: Column,
    trend: Column,
    used: Column,
    inputs: Column,
    made: Column,
    sold: Column,
    spoiled: Column,
    target: Column,
    available: Column,
    sales: f64,
    spending: f64,
};
var catalog: [40]Item = undefined;
var recipe: [1600]economy.Pair = undefined;
var markets: [40]Market = undefined;
var results: [40]Report = undefined;
var events: [2435][2]f64 = undefined;
var active: usize = 0;
var length: usize = 0;
const clamp = std.math.clamp;
export fn items() *[40]Item {
    return &catalog;
}
export fn inputs() *[1600]economy.Pair {
    return &recipe;
}
export fn schedule() *[2435][2]f64 {
    return &events;
}

export fn reset(n: usize, pairs: usize) bool {
    active = 0;
    if (n == 0 or n > markets.len or pairs > recipe.len) return false;
    var cursor: usize = 0;
    for (catalog, 0..) |item, i| {
        if (!(item.price > 0 and item.normal > 0 and item.retail >= 0 and item.decay >= 0 and item.decay <= 1)) return false;
        if (!(item.end >= @as(f64, @floatFromInt(cursor)) and item.end <= @as(f64, @floatFromInt(pairs))) or @floor(item.end) != item.end) return false;
        const end: usize = @intFromFloat(item.end);
        if (i < 5 and end != 0) return false;
        for (recipe[cursor..end]) |part| {
            if (!(part.key >= 0 and part.key < @as(f64, @floatFromInt(i)) and @floor(part.key) == part.key and part.value > 0)) return false;
        }
        cursor = end;
    }
    if (cursor != pairs) return false;
    length = pairs;
    for (markets[0..n], 0..) |*m, j| {
        m.* = std.mem.zeroes(Market);
        m.scale = 1 + @as(f64, @floatFromInt(j)) / 16;
        const r = &m.r;
        r.spillover = 1;
        r.spare = 0.4;
        r.dock_start = @floatFromInt(length);
        for (catalog, 0..) |item, i| {
            r.price[i] = item.price;
            r.previous_cost[i] = item.price;
            r.unit_cost[i] = item.price;
            r.stock[i] = item.normal * m.scale;
            if (i < 5) continue;
            r.recipe_end[i] = item.end;
            r.costs.enabled[i] = 1;
            r.costs.price[i] = item.price;
            r.costs.digging[i] = 1;
            r.costs.level[i] = 1;
            r.costs.grade[i] = 1;
            r.costs.maintenance_paid[i] = 1;
            r.costs.hazard[i] = item.hazard;
            r.costs.spoilage[i] = item.decay;
            r.prices.base[i] = item.price;
            r.decay[i] = item.decay;
            r.rate[i] = 1;
            r.setup[i] = 1;
            r.cluster_factor[i] = 1;
            r.location[i] = 1;
            r.throughput_base[i] = item.normal * m.scale * 1.35;
            r.demand.minimum[i] = item.normal * m.scale * 0.12;
            r.demand.months[i] = if (item.decay > 0.01) 2 else if (item.hazard != 0) 3 else 4;
        }
    }
    active = n;
    return true;
}

fn month(demand: f64, supply: f64) f64 {
    if (active == 0 or !(demand >= 0 and demand <= 4 and supply >= 0 and supply <= 4)) return std.math.nan(f64);
    var sales: f64 = 0;
    for (markets[0..active]) |*m| {
        const r = &m.r;
        var start: usize = 0;
        for (catalog, 0..) |item, i| {
            const normal = item.normal * m.scale;
            r.demand.baseline[i] = normal * demand;
            r.demand.observed[i] = r.used[i];
            r.demand.previous[i] = r.demand.trend[i];
            r.used[i] = 0;
            r.inputs[i] = 0;
            if (i < 5) {
                const incoming = @min(normal * supply, @max(0, normal * 3 - r.stock[i]));
                r.stock[i] += incoming;
                r.supply[i] = r.stock[i];
                m.spending += incoming * item.price;
                continue;
            }
            r.orders[i] = item.retail * m.scale * demand;
            r.ex_freight[i] = r.price[i];
            const end: usize = @intFromFloat(item.end);
            var materials: f64 = 0;
            var energy: f64 = 0;
            for (recipe[start..end]) |part| {
                const cost = r.price[@intFromFloat(part.key)] * part.value;
                if (part.key == 2) energy += cost else materials += cost;
            }
            r.costs.materials[i] = materials;
            r.costs.energy[i] = energy;
            start = end;
        }
        var cursor: usize = 0;
        if (!economy.close(r, recipe[0..length], &cursor) or cursor != length) return std.math.nan(f64);
        for (5..40) |i| {
            const p = &r.prices;
            const prior = r.price[i];
            const sold = r.purchased[i];
            r.stock[i] -= sold;
            r.used[i] += sold;
            m.sales += sold * prior;
            sales += sold * prior;
            r.previous_cost[i] = r.costs.total[i];
            const quote = clamp(p.anchor[i] * p.pressure[i], p.base[i] * 0.1, p.base[i] * 16);
            const rising = (p.shortage[i] > 0.15 or p.stock_ratio[i] < 0.15) and quote > prior;
            const change = (quote - prior) * (if (rising) @as(f64, 0.42) else 0.24);
            r.price[i] = prior + clamp(change, -prior * 0.16, prior * (if (rising) @as(f64, 0.38) else 0.2));
        }
    }
    return sales;
}

export fn step(demand: f64, supply: f64) f64 {
    return month(demand, supply);
}
export fn advance(count: usize) f64 {
    if (count > events.len) return std.math.nan(f64);
    var total: f64 = 0;
    for (events[0..count]) |event| total += month(event[0], event[1]);
    return total;
}

export fn report() *[40]Report {
    for (markets[0..active], 0..) |*m, j| {
        const r = &m.r;
        results[j] = .{ .stock = r.stock, .price = r.price, .cost = r.previous_cost, .basis = r.unit_cost, .trend = r.demand.trend, .used = r.used, .inputs = r.inputs, .made = r.made, .sold = r.purchased, .spoiled = r.spoiled, .target = r.demand.target, .available = r.available, .sales = m.sales, .spending = m.spending };
    }
    return &results;
}
