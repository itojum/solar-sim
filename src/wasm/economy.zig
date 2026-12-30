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

fn operatingAnchor(base: f64, cost: f64, basis: f64) f64 {
    return 0.28 * base + 0.48 * cost + 0.24 * basis;
}

fn stockPressure(ratio: f64, shortage: f64) f64 {
    return std.math.clamp(1.82 / (0.4 + ratio) + 1.5 * shortage, 0.38, 5);
}

fn quote(p: *Prices, first: u32, end: u32) bool {
    if (first > end or end > p.base.len) return false;
    for (first..end) |i| {
        p.anchor[i] = operatingAnchor(p.base[i], p.cost[i], p.basis[i]);
        p.pressure[i] = stockPressure(p.stock_ratio[i], p.shortage[i]);
        p.own_pressure[i] = stockPressure(p.own_ratio[i], p.shortage[i]);
        if (!std.math.isFinite(p.anchor[i]) or !std.math.isFinite(p.pressure[i]) or
            !std.math.isFinite(p.own_pressure[i])) return false;
    }
    return true;
}

test "empty, full, invalid ranges and non-finite result" {
    var prices = std.mem.zeroes(Prices);
    try std.testing.expect(quote(&prices, 0, 0));
    try std.testing.expect(quote(&prices, 0, 40));
    try std.testing.expect(!quote(&prices, 5, 4));
    try std.testing.expect(!quote(&prices, 0, 41));
    prices.cost[39] = std.math.nan(f64);
    try std.testing.expect(!quote(&prices, 5, 40));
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
fn demandBatch(d: *Demand, first: u32, end: u32) bool {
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

// The total is independent of the physical release. Freight is mixed later.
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
fn costBatch(c: *Costs, first: u32, end: u32) bool {
    if (first > end or end > c.price.len) return false;
    for (first..end) |i| {
        if (c.enabled[i] == 0) continue;
        if (i < 5 or !(c.price[i] > 0)) return false;
        const machinery = 1 + 0.055 * (c.level[i] - 1);
        const factor = c.price[i] * c.digging[i] / machinery;
        c.total[i] = @import("basicCosts.zig").unitCost(.{
            .price = c.price[i],
            .materials = c.materials[i],
            .energy = c.energy[i],
            .digging = c.digging[i],
            .machinery = machinery,
            .factor = factor,
            .payroll = if (c.paid[i] != 0) c.payroll_rate[i] else null,
            .unmanned = c.unmanned[i] != 0,
            .grade = c.grade[i],
            .damage = c.damage[i],
            .maintenance_paid = c.maintenance_paid[i],
            .hazard = c.hazard[i] != 0,
            .cluster = c.cluster[i],
            .spoilage = c.spoilage[i],
        }) orelse return false;
    }
    return true;
}

test "trend excludes contracts, reserve covers one shipment" {
    var demand = std.mem.zeroes(Demand);
    demand.baseline[5] = 10;
    demand.observed[5] = 35;
    demand.committed[5] = 2;
    demand.months[5] = 3;
    demand.minimum[5] = 15;
    try std.testing.expect(demandBatch(&demand, 0, 40));
    try std.testing.expectEqual(18.0, demand.trend[5]);
    try std.testing.expectApproxEqAbs(14.4, demand.estimate[5], 1e-12);
    try std.testing.expectEqual(47.0, demand.target[5]);
    try std.testing.expect(!demandBatch(&demand, 0, 41));
}

test "paid labor is excluded from loss and inactive lines are untouched" {
    var costs = std.mem.zeroes(Costs);
    costs.enabled[5] = 1;
    costs.price[5] = 100;
    costs.digging[5] = 1;
    costs.level[5] = 1;
    costs.grade[5] = 1;
    costs.maintenance_paid[5] = 1;
    costs.paid[5] = 1;
    costs.payroll_rate[5] = 0.5;
    costs.total[6] = 77;
    try std.testing.expect(costBatch(&costs, 5, 40));
    try std.testing.expectApproxEqAbs(50.0 + 9.2 / 0.975, costs.total[5], 1e-12);
    try std.testing.expectEqual(77.0, costs.total[6]);
    costs.energy[5] = std.math.inf(f64);
    try std.testing.expect(!costBatch(&costs, 5, 40));
}

// One fixed-size block per market. Variable length recipes and dock stores
// live in a shared tail of pairs. No allocation or JS callbacks during a close.
pub const Region = extern struct {
    demand: Demand,
    costs: Costs,
    prices: Prices,
    stock: Column,
    used: Column,
    inputs: Column,
    price: Column,
    previous_cost: Column,
    unit_cost: Column,
    freight: Column,
    embedded: Column,
    cost_freight: Column,
    reserved: Column,
    supply: Column,
    floor: Column,
    decay: Column,
    ex_freight: Column,
    rate: Column,
    location: Column,
    throughput_base: Column,
    cluster_factor: Column,
    setup: Column,
    cash: Column,
    limited: Column,
    orders: Column,
    exports: Column,
    recipe_end: Column,
    available: Column,
    plan: Column,
    halted: Column,
    made: Column,
    spoiled: Column,
    purchased: Column,
    is_district: f64,
    recovery: f64,
    spillover: f64,
    spare: f64,
    repair_limit: f64,
    emergency_limit: f64,
    emergency_made: f64,
    dock_start: f64,
    dock_count: f64,
};
pub const Pair = extern struct { key: f64, value: f64 };


pub export fn productionBuffer() usize {
    if (comptime @import("builtin").is_test) return 0;
    return @import("state.zig").end();
}
export fn regionSize() usize {
    return @sizeOf(Region);
}

export fn closeMonth(count: u32, pairs: u32) bool {
    if (comptime @import("builtin").is_test) return false;
    const start = productionBuffer();
    const bytes: u64 = @as(u64, @wasmMemorySize(0)) * 65536;
    const used = start + @as(u64, count) * @sizeOf(Region) + @as(u64, pairs) * @sizeOf(Pair);
    if (used > bytes) return false;
    const regions: [*]Region = @ptrFromInt(start);
    const entries: [*]Pair = @ptrFromInt(start + count * @sizeOf(Region));
    var cursor: usize = 0;
    for (regions[0..count]) |*region| {
        if (!close(region, entries[0..pairs], &cursor)) return false;
    }
    return cursor == pairs;
}

const material = 33;
const parts = [_]usize{ 34, 35, 36, 24 };
const Recipes = [40][]const Pair;
const clamp = std.math.clamp;

fn index(value: f64, limit: usize) ?usize {
    if (!(value >= 0 and value <= @as(f64, @floatFromInt(limit))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}

pub fn close(r: *Region, entries: []Pair, cursor: *usize) bool {
    return closeRegion(r, entries, cursor, false, null);
}

// A market always supplies both opening prices and raw recipe quantities.
// Price them in their original order, as part of the validation pass.
pub fn closeRegion(r: *Region, entries: []Pair, cursor: *usize, price_recipe: bool, basic: ?*const [5]f64) bool {
    var recipes: Recipes = undefined;
    for (5..40) |i| {
        const end = index(r.recipe_end[i], entries.len) orelse return false;
        if (end < cursor.*) return false;
        recipes[i] = entries[cursor.*..end];
        var energy: f64 = 0;
        var materials: f64 = 0;
        for (recipes[i]) |item| {
            const key = index(item.key, i - 1) orelse return false;
            if (!(item.value >= 0)) return false;
            if (price_recipe) {
                const value = r.price[key] * item.value;
                if (key == 2) energy += value else materials += value;
            }
        }
        if (price_recipe) {
            r.costs.energy[i] = energy;
            r.costs.materials[i] = materials;
        }
        cursor.* = end;
    }
    const end = index(r.dock_start, entries.len) orelse return false;
    if (end < cursor.*) return false;
    const emergency = entries[cursor.*..end];
    for (emergency) |item| {
        if (index(item.key, 4) == null or !(item.value > 0)) return false;
    }
    const count = index(r.dock_count, (entries.len - end) / parts.len) orelse return false;
    cursor.* = end + count * parts.len;
    const docks = entries[end..cursor.*];

    if (basic) |needs| expandOrders(&r.demand, &recipes, needs);
    if (!demandBatch(&r.demand, 0, 40) or !costBatch(&r.costs, 5, 40)) return false;
    plan(r, &recipes);
    allocate(r, &recipes, docks, count);
    emergencyOxygen(r, emergency);
    for (5..40) |i| {
        const bought = @min(r.orders[i], @max(0, r.stock[i] - r.reserved[i]));
        r.purchased[i] = bought;
        const left = r.stock[i] - bought;
        const target = r.demand.target[i];
        const kept = target - r.exports[i];
        const p = &r.prices;
        p.cost[i] = if (r.costs.enabled[i] != 0) r.costs.total[i] else r.previous_cost[i];
        const direct = if (r.freight[i] < 0) r.embedded[i] else @min(r.embedded[i], r.freight[i]);
        p.basis[i] = @max(0, r.unit_cost[i] - direct);
        p.stock_ratio[i] = if (target > 0) left / target else 1;
        p.own_ratio[i] = if (kept > 0) left / kept else 1;
        p.shortage[i] = if (r.orders[i] > 0) 1 - bought / r.orders[i] else 0;
        if (!std.math.isFinite(r.unit_cost[i]) or !std.math.isFinite(left) or !std.math.isFinite(r.made[i]) or
            !std.math.isFinite(r.available[i]) or !std.math.isFinite(r.embedded[i])) return false;
    }
    return quote(&r.prices, 5, 40);
}

// Expand local and export orders through the same validated recipes as
// production. An unavailable line has an empty recipe. Its buyers import
// the item itself, so no local inputs are reserved for it.
fn expandOrders(d: *Demand, recipes: *const Recipes, needs: *const [5]f64) void {
    for (0..35) |offset| {
        const i = 39 - offset;
        const order = d.baseline[i];
        const committed = d.committed[i];
        if (order == 0 and committed == 0) continue;
        for (recipes[i]) |pair| {
            const j: usize = @intFromFloat(pair.key);
            if (order != 0) d.baseline[j] += order * pair.value;
            if (committed != 0) d.committed[j] += committed * pair.value;
        }
    }
    for (needs, 0..) |need, i| d.baseline[i] = need + d.baseline[i];
}

test "upstream demand uses the same recipes, with separate export orders and household needs" {
    var d = std.mem.zeroes(Demand);
    d.baseline[7] = 2;
    d.baseline[6] = 1;
    d.committed[7] = 4;
    var recipes: Recipes = undefined;
    var pairs = [_]Pair{ .{ .key = 0, .value = 3 }, .{ .key = 6, .value = 2 }, .{ .key = 5, .value = 1 } };
    for (5..40) |i| recipes[i] = pairs[0..0];
    recipes[6] = pairs[0..1];
    recipes[7] = pairs[1..3];
    expandOrders(&d, &recipes, &.{ 10, 8, 0, 0, 0 });
    try std.testing.expectEqual(5.0, d.baseline[6]);
    try std.testing.expectEqual(2.0, d.baseline[5]);
    try std.testing.expectEqual(25.0, d.baseline[0]);
    try std.testing.expectEqual(8.0, d.baseline[1]);
    try std.testing.expectEqual(24.0, d.committed[0]);
    try std.testing.expectEqual(4.0, d.committed[5]);
}

// Stock loss precedes all lines. Each ceiling can use upstream capacity,
// but the ceiling itself never reserves or spends any stock.
fn plan(r: *Region, recipes: *const Recipes) void {
    for (5..40) |i| {
        const target = @max(r.demand.target[i], r.floor[i]);
        r.demand.target[i] = target;
        const stock = r.stock[i];
        const spoiled = @min(stock, r.decay[i] * (stock + @max(0, stock - 2 * target)));
        r.spoiled[i] = spoiled;
        r.stock[i] -= spoiled;
        r.used[i] += spoiled;
        r.made[i] = 0;
        r.available[i] = 0;
        r.plan[i] = 0;
        r.halted[i] = 1;
        if (r.costs.enabled[i] == 0) continue;
        const margin = clamp(r.ex_freight[i] / @max(0.001, r.previous_cost[i]) - 1, -1, 2);
        if (margin < -0.7 or (margin < -0.28 and r.stock[i] >= 0.6 * target)) continue;
        const commercial = clamp(0.9 + 0.52 * margin, 0.16, 1.34) * r.setup[i];
        var throughput = r.throughput_base[i] * commercial;
        if (r.is_district == 0) throughput *= r.rate[i];
        throughput *= 1 / r.costs.digging[i];
        throughput *= r.spillover;
        throughput *= r.cluster_factor[i];
        var ceiling = throughput;
        for (recipes[i]) |input| {
            if (!(ceiling > 0)) break;
            const j: usize = @intFromFloat(input.key);
            const free = if (j < 5) r.supply[j] else @max(0, r.stock[j] + r.available[j] - r.reserved[j]);
            ceiling = @min(ceiling, free / input.value);
        }
        r.available[i] = ceiling;
        const buffer = target * (1 + clamp(margin, 0, 1) * r.spare * @min(2, r.location[i]));
        const desired = @max(0, r.demand.estimate[i] + (buffer - r.stock[i]) * 0.36);
        r.plan[i] = @min(desired * @min(1, r.rate[i]), throughput, @max(0, target * 2.5 - r.stock[i]));
        r.halted[i] = if (desired > 0 and throughput <= 0) 1 else 0;
    }
}

// Match allocation.ts: screen forward, bid backward, release forward.
fn allocate(r: *Region, recipes: *const Recipes, docks: []Pair, count: usize) void {
    var quantity = r.plan;
    var repair: f64 = 0;
    if (r.repair_limit > 0 and r.stock[material] < r.reserved[material]) {
        for (recipes[material]) |input| {
            if (input.key == 2) {
                repair = @min(r.repair_limit, (r.reserved[material] - r.stock[material]) * input.value);
                break;
            }
        }
    }
    // Each installed factory has one product (factories.ts).
    for (5..40) |i| {
        if (!(quantity[i] > 0)) continue;
        if (r.limited[i] != 0) {
            var bill: f64 = 0;
            for (recipes[i]) |input| bill += quantity[i] * input.value * r.price[@intFromFloat(input.key)];
            if (bill > r.cash[i]) quantity[i] *= r.cash[i] / bill;
        }
        if (!(quantity[i] > 0)) continue;
        for (recipes[i]) |input| {
            const j: usize = @intFromFloat(input.key);
            const held = if (j < 5) r.supply[j] + (if (j == 2 and i == material) repair else 0) else @max(0, r.stock[j] + quantity[j] - r.reserved[j]);
            quantity[i] = @min(quantity[i], held / input.value);
        }
    }
    var priority = std.mem.zeroes(Column);
    var required = std.mem.zeroes(Column);
    var weighted = std.mem.zeroes(Column);
    for (0..35) |reverse| {
        const i = 39 - reverse;
        const n = quantity[i];
        if (!(n > 0)) continue;
        const target = r.demand.target[i];
        const gap = if (target > 0) clamp(1 - r.stock[i] / target, 0, 1) else 0;
        const value = clamp(r.price[i] / @max(0.001, r.previous_cost[i]), 0.15, 3);
        var weight = (0.35 + 0.65 * value) * (0.6 + 1.7 * gap);
        if (r.reserved[i] > 0) weight *= if (r.recovery != 0) @as(f64, 3) else 1.8;
        if (r.recovery != 0 and (i == 37 or i == 38 or i == 32)) weight *= 0.35;
        priority[i] = if (required[i] > 0) 0.6 * weight + 0.4 * weighted[i] / required[i] else weight;
        for (recipes[i]) |input| {
            const j: usize = @intFromFloat(input.key);
            required[j] += n * input.value;
            weighted[j] += n * input.value * priority[i];
        }
    }
    for (5..40) |i| {
        if (r.costs.enabled[i] == 0) continue;
        var freight: f64 = 0;
        for (recipes[i]) |input| freight += r.embedded[@intFromFloat(input.key)] * input.value;
        r.cost_freight[i] = clamp(freight, 0, r.costs.total[i]);
        if (i == material) r.supply[2] += repair;
        const order = quantity[i];
        var made = order;
        if (order > 0) {
            for (recipes[i]) |input| {
                const j: usize = @intFromFloat(input.key);
                const free = if (j < 5) r.supply[j] else @max(0, r.stock[j] - r.reserved[j]);
                made = @min(made, free / input.value);
                if (free < required[j] and weighted[j] > 0) made = @min(made, free * priority[i] * order / weighted[j]);
                required[j] = @max(0, required[j] - input.value * order);
                weighted[j] = @max(0, weighted[j] - input.value * order * priority[i]);
            }
        }
        if (i == material) r.supply[2] -= repair;
        if (!(made > 0)) {
            if (r.stock[i] < r.demand.target[i]) r.halted[i] = 1;
            continue;
        }
        consume(r, recipes[i], made);
        mix(r, i, made);
        for (parts, 0..) |item, slot| {
            if (item != i) continue;
            r.reserved[i] = 0;
            for (docks[slot * count .. (slot + 1) * count]) |*dock| {
                const lot = @min(r.stock[i], @max(0, dock.key - dock.value));
                if (lot > 0) {
                    dock.value += lot;
                    r.stock[i] -= lot;
                    r.used[i] += lot;
                }
                r.reserved[i] += @max(0, dock.key - dock.value);
            }
        }
    }
}

fn consume(r: *Region, recipe: []const Pair, made: f64) void {
    for (recipe) |input| {
        const j: usize = @intFromFloat(input.key);
        const qty = input.value * made;
        if (j < 5) r.supply[j] = @max(0, r.supply[j] - qty);
        r.stock[j] = @max(0, r.stock[j] - qty);
        r.used[j] += qty;
        r.inputs[j] += qty;
    }
}

fn mix(r: *Region, i: usize, made: f64) void {
    const stock = r.stock[i];
    const weight = made / (stock + made);
    if (r.freight[i] > 0) r.freight[i] *= if (stock > 0) stock / (stock + made) else 0;
    r.unit_cost[i] += (r.costs.total[i] - r.unit_cost[i]) * weight;
    r.embedded[i] += (r.cost_freight[i] - r.embedded[i]) * weight;
    r.stock[i] += made;
    r.made[i] += made;
}

fn emergencyOxygen(r: *Region, recipe: []const Pair) void {
    r.emergency_made = 0;
    if (!(r.emergency_limit > 0 and r.orders[5] > r.stock[5])) return;
    var amount = @min(@max(0, r.emergency_limit - r.made[5]), r.orders[5] - r.stock[5]);
    for (recipe) |input| {
        const j: usize = @intFromFloat(input.key);
        amount = @min(amount, @max(0, r.stock[j] - r.floor[j]) / input.value);
    }
    if (!(amount > 0)) return;
    consume(r, recipe, amount);
    r.emergency_made = amount;
    const normal = r.made[5];
    mix(r, 5, amount);
    r.made[5] = normal; // TS posts this extra lot after local learning.
    r.halted[5] = 0;
}

test "two workshops split a scarce input without spending it twice" {
    var r = std.mem.zeroes(Region);
    var inputs = [_]Pair{ .{ .key = 0, .value = 1 }, .{ .key = 0, .value = 1 } };
    r.stock[0] = 2;
    r.supply[0] = 2;
    r.spillover = 1;
    for (5..40) |i| {
        r.recipe_end[i] = if (i == 5) 1 else 2;
        if (i > 6) continue;
        r.costs.enabled[i] = 1;
        r.costs.price[i] = 1;
        r.costs.digging[i] = 1;
        r.price[i] = 1;
        r.previous_cost[i] = 1;
        r.ex_freight[i] = 1;
        r.rate[i] = 1;
        r.throughput_base[i] = 10;
        r.cluster_factor[i] = 1;
        r.setup[i] = 1;
        r.demand.baseline[i] = 2;
        r.demand.observed[i] = 2;
        r.demand.months[i] = 2;
    }
    r.dock_start = 2;
    var cursor: usize = 0;
    try std.testing.expect(close(&r, &inputs, &cursor));
    try std.testing.expectEqual(2, cursor);
    try std.testing.expectEqual(1.0, r.made[5]);
    try std.testing.expectEqual(1.0, r.made[6]);
    try std.testing.expectEqual(2.0, r.inputs[0]);
    try std.testing.expectEqual(0.0, r.stock[0]);
}

test "reject a missing ingredient, forward dependency or truncated dock row" {
    var r = std.mem.zeroes(Region);
    var entries = [_]Pair{.{ .key = 5, .value = 1 }};
    var cursor: usize = 0;
    @memset(r.recipe_end[5..], 1);
    try std.testing.expect(!close(&r, entries[0..0], &cursor));
    try std.testing.expect(!close(&r, &entries, &cursor));
    entries[0].key = 1;
    r.dock_start = 1;
    r.dock_count = 1;
    try std.testing.expect(!close(&r, &entries, &cursor));
}

test "market prices raw recipes from opening prices and overwrites both previous costs" {
    var r = std.mem.zeroes(Region);
    var inputs = [_]Pair{
        .{ .key = 0, .value = 3 },
        .{ .key = 2, .value = 4 },
        .{ .key = 1, .value = 0.5 },
    };
    r.price[0] = 2;
    r.price[1] = 7;
    r.price[2] = 5;
    @memset(r.recipe_end[5..], inputs.len);
    r.dock_start = inputs.len;
    r.costs.materials[6] = 18;
    r.costs.energy[6] = 17;
    var cursor: usize = 0;
    try std.testing.expect(closeRegion(&r, &inputs, &cursor, true, null));
    try std.testing.expectEqual(9.5, r.costs.materials[5]);
    try std.testing.expectEqual(20.0, r.costs.energy[5]);
    try std.testing.expectEqual(0.0, r.costs.materials[6]);
    try std.testing.expectEqual(0.0, r.costs.energy[6]);
}
