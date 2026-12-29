// Single-site replay only. The full game remains the independent reference.
const std = @import("std");
const economy = @import("economy.zig");
const Column = [40]f64;

pub const Catalog = extern struct {
    domestic: Column,
    capital: Column,
    normal: Column,
    months: Column,
};
pub const Input = extern struct {
    supply: Column,
    inquiries: Column,
    population: f64,
    visitors: f64,
    industry: f64,
    unmanned: f64,
    earth: f64,
    military: f64,
    blockade: f64,
    yards: f64,
    projects: f64,
    works: f64,
    arms: f64,
    farm_reserves: f64,
    farm_payroll: f64,
    farm_revenue: f64,
    essentials: f64,
    extra: f64,
    aspirations: f64,
    clothing: f64,
    prepared: f64,
    durable: f64,
    oxygen_returned: f64,
    target27: f64,
    target28: f64,
    made27: f64,
    made28: f64,
    pantry_daily: f64,
};
fn attainable(stock: f64, made: f64, target: f64) f64 {
    if (target == 0) return 1;
    return 0.25 + 0.75 * @min(1, (stock + made) * 2 / target);
}
fn ration(bids: *Column, prices: *const Column, items: []const usize, cash: f64) void {
    var value: f64 = 0;
    for (items) |i| value += bids[i] * prices[i];
    const ratio = if (cash != 0 and value != 0) @min(1, cash / value) else 0;
    for (items) |i| bids[i] *= ratio;
}

pub const Split = struct {
    retail: Column = @splat(0),
    public: Column = @splat(0),
};

pub fn prepare(r: *economy.Region, entries: []const economy.Pair, c: *const Catalog, x: *const Input) bool {
    var split: Split = .{};
    return generate(r, entries, c, x, &split);
}
pub fn generate(r: *economy.Region, entries: []const economy.Pair, c: *const Catalog, x: *const Input, split: *Split) bool {
    const people = if (x.unmanned != 0) 0 else (x.population + x.visitors) / 1000;
    const lines = if (x.industry >= 0) x.industry else if (x.unmanned != 0) 100 else @max(0.02, x.population / 1000);
    var bids = std.mem.zeroes(Column);
    const d = &r.demand;
    for (0..40) |i| {
        d.committed[i] = @max(0, x.supply[i]) + x.inquiries[i];
        if (i < 5) continue;
        d.minimum[i] = if (r.costs.enabled[i] != 0) c.normal[i] * lines * 0.12 else 0;
        d.months[i] = c.months[i];
        d.pantry[i] = if (i == 31) x.pantry_daily * 30 else 0;
        d.cargo[i] = 2 * x.inquiries[i];
        const factor = switch (i) {
            5 => x.essentials,
            27 => x.essentials * attainable(r.stock[i], x.made27, x.target27),
            28 => x.essentials * attainable(r.stock[i], x.made28, x.target28),
            else => x.extra * x.aspirations,
        };
        var retail = c.domestic[i] * people * factor;
        if (i == 5) retail -= x.oxygen_returned;
        if (i == 30 and x.clothing >= 0) retail = x.clothing;
        if (i == 31 and x.prepared >= 0) retail = x.prepared;
        if (i == 32 and x.durable >= 0) retail = x.durable;
        split.retail[i] = retail;
        var need = c.capital[i] * lines;
        if (x.unmanned != 0 and (i == 20 or i == 27 or i == 37 or i == 38)) need = 0;
        switch (i) {
            20 => {
                const room = @max(0, x.farm_reserves - x.farm_payroll) * 0.12 + @max(0, x.farm_revenue) * 0.04;
                if (!(r.price[i] > 0)) return false;
                need = @min(need, room / r.price[i]);
            },
            26 => need *= 0.85,
            27 => if (x.earth == 0) {
                need *= 1.8;
            },
            33 => need = x.projects,
            34...36 => need *= if (x.yards != 0) 0.36 + 0.6 * x.yards else 0,
            37, 38 => need *= (0.45 + x.military / 90) * (if (x.blockade != 0) @as(f64, 2.4) else 1),
            else => {},
        }
        if (i != 20 and i != 39) bids[i] = need;
        r.orders[i] = retail + d.replacements[i] + (if (i == 20) need else 0);
    }
    // Construction pays via its own desk and must not buy materials twice.
    const paid = @min(bids[33] * r.price[33], 0.75 * x.works);
    bids[33] = 0;
    ration(&bids, &r.price, &.{ 22, 23, 25, 26, 27 }, @max(0, x.works - paid - x.works * 0.1));
    ration(&bids, &r.price, &.{ 34, 35, 36, 37, 38 }, x.arms);
    for (5..40) |i| {
        r.orders[i] += bids[i];
        if (i >= 34 and i <= 36) r.orders[i] *= 0.1;
        if (!std.math.isFinite(r.orders[i]) or r.orders[i] < 0) return false;
    }
    split.public = bids;
    // Propagate firm orders only through operating local lines. Validate the
    // offsets here because this pass precedes economy.close's own checks.
    var end = entries.len;
    for (0..35) |rev| {
        const i = 39 - rev;
        const last = r.recipe_end[i];
        const first = if (i == 5) 0 else r.recipe_end[i - 1];
        if (!(first >= 0 and first <= last and last <= @as(f64, @floatFromInt(end))) or @floor(first) != first or @floor(last) != last) return false;
        end = @intFromFloat(first);
        if (d.committed[i] == 0) continue;
        for (entries[end..@intFromFloat(last)]) |part| {
            if (!(part.key >= 0 and part.key < @as(f64, @floatFromInt(i))) or @floor(part.key) != part.key) return false;
            d.committed[@intFromFloat(part.key)] += d.committed[i] * part.value;
        }
    }
    return true;
}

test "construction and farm caps, defense rationing and ship servicing" {
    var r = std.mem.zeroes(economy.Region);
    var x = std.mem.zeroes(Input);
    var c = std.mem.zeroes(Catalog);
    r.price = @splat(1);
    x.industry = 1;
    x.projects = 100;
    x.works = 100;
    x.yards = 1;
    x.arms = 4;
    x.farm_reserves = 100;
    x.farm_payroll = 50;
    x.farm_revenue = 25;
    c.capital[20] = 20;
    c.capital[22] = 30;
    c.capital[34] = 100;
    try std.testing.expect(prepare(&r, &.{}, &c, &x));
    try std.testing.expectEqual(7.0, r.orders[20]);
    try std.testing.expectEqual(15.0, r.orders[22]);
    try std.testing.expectEqual(0.0, r.orders[33]);
    try std.testing.expectApproxEqAbs(0.4, r.orders[34], 1e-12);
}

test "two upstream stages, clipped contracts, backorders and corrupt references" {
    var r = std.mem.zeroes(economy.Region);
    var x = std.mem.zeroes(Input);
    var c = std.mem.zeroes(Catalog);
    r.price = @splat(1);
    x.population = 1000;
    x.essentials = 1;
    x.target28 = 10;
    c.domestic[28] = 2;
    x.supply[6] = -1;
    x.inquiries[6] = 3;
    r.recipe_end = @splat(2);
    r.recipe_end[5] = 1;
    var parts = [_]economy.Pair{ .{ .key = 0, .value = 4 }, .{ .key = 5, .value = 2 } };
    try std.testing.expect(prepare(&r, &parts, &c, &x));
    try std.testing.expectEqual(0.5, r.orders[28]);
    try std.testing.expectEqual(24.0, r.demand.committed[0]);
    try std.testing.expectEqual(6.0, r.demand.cargo[6]);
    parts[1].key = 6;
    try std.testing.expect(!prepare(&r, &parts, &c, &x));
    r.recipe_end[39] = 3;
    try std.testing.expect(!prepare(&r, &parts, &c, &x));
}
