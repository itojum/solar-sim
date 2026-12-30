// The market pass still owns inventory, the regional allocations and the
// replacement book. Only site characteristics and the asset register need
// to travel from TS. Layout: header, lots, sites, home quotes, site details,
// dock losses in component order, then each site's factories and equipment.
const std = @import("std");
const economy = @import("economy.zig");
const allocation_table = @import("siteAllocation.zig");
const upkeep = @import("siteUpkeep.zig");
const home = @import("homeUpkeep.zig");
const material = 33;
const parts = [_]usize{ 34, 35, 36, 24 };

const Header = extern struct {
    terms: upkeep.Terms,
    dwelling: f64,
    warrant: f64,
    count: f64,
    works: f64, // overwritten by reserve: 1 if limits were assigned
};
const Detail = extern struct {
    household: f64,
    opening: f64,
    warrant: f64,
    spoiled: [5]f64,
};
const head = @sizeOf(Header) / 8;
const width = @sizeOf(upkeep.Site) / 8;
const fixed = 4 + width + 1 + @sizeOf(Detail) / 8 + parts.len;

fn siteCount(data: []const f64) ?usize {
    if (data.len < head) return null;
    const h: *const Header = @ptrCast(data.ptr);
    if (!(h.count > 0 and h.count <= @as(f64, @floatFromInt((data.len - head) / fixed))) or @floor(h.count) != h.count) return null;
    return @intFromFloat(h.count);
}

pub fn assets(data: []f64, count: usize) ?[]upkeep.Site {
    if (count != (siteCount(data) orelse return null)) return null;
    return @ptrCast(data[head + 4 * count ..][0 .. width * count]);
}

pub fn weights(data: []f64, count: usize) ?[]f64 {
    if (count != (siteCount(data) orelse return null)) return null;
    return data[head + count * fixed ..];
}

pub fn damage(data: []const f64, index: usize) ?f64 {
    const count = siteCount(data) orelse return null;
    if (index >= count) return null;
    const s: *const upkeep.Site = @ptrCast(data[head + 4 * count + index * width ..].ptr);
    return s.damage;
}

pub fn lots(data: []f64, count: usize) ?[]f64 {
    if (count != (siteCount(data) orelse return null)) return null;
    return if (data[head - 1] == 0) data[0..0] else data[head..][0 .. count * 4];
}

pub fn homes(data: []f64, count: usize) ?[]const f64 {
    if (count != (siteCount(data) orelse return null)) return null;
    return data[head + (4 + width) * count ..][0..count];
}

fn quote(s: *upkeep.Site, rest: *[]f64, renewal: []const f64, year: f64) bool {
    const factories = upkeep.take(upkeep.Factory, rest, s.assets.factories) orelse return false;
    const equipment = upkeep.take(upkeep.Facility, rest, s.assets.equipment) orelse return false;
    // In the combined pass this slot links to an effective expansion
    // including the pit. Do not charge that same pit a second time.
    for (factories) |*factory| {
        const ref = factory.pit;
        if (ref != -1) {
            if (!(ref >= 0 and ref < @as(f64, @floatFromInt(renewal.len))) or @floor(ref) != ref) return false;
            factory.expansion = renewal[@intFromFloat(ref)];
        }
        factory.pit = 0;
    }
    const bill = s.assets.estimate(.{
        .population = s.population,
        .damage = s.damage,
        .automation = s.automation,
        .metal = s.metal,
        .city = s.city != 0,
    }, year, factories, equipment, true);
    s.due = if (s.abandoned != 0) 0 else bill.due;
    // Spoilage lives in the market and Detail in this combined pass.
    // Use the standalone spoilage slot to carry the invoice denominator.
    s.spoiled = bill.units;
    return true;
}

pub fn run(data: []f64, region: *economy.Region, allocation: []f64, renewal: []const f64, civil: f64, price: f64) bool {
    const n = siteCount(data) orelse return false;
    const h: *Header = @ptrCast(data.ptr);
    if (h.count != region.dock_count or !(h.terms.year > 0 and h.terms.price > 0 and h.dwelling > 0)) return false;
    const pooled = region.is_district != 0;
    if (!pooled and (n != 1 or allocation.len != 0)) return false;
    const local = if (pooled) (allocation_table.stores(allocation, n) orelse return false) else null;
    return maintain(h, data, n, region, local, renewal, civil, price);
}

fn maintain(h: *Header, data: []f64, n: usize, region: *economy.Region, local: ?[]const allocation_table.Site, renewal: []const f64, civil: f64, price: f64) bool {
    const pooled = local != null;
    const book = data[head - 1 ..][0 .. 1 + 4 * n];
    const rows: [][4]f64 = @ptrCast(book[1..]);
    const sites = assets(data, n) orelse return false;
    var rest = data[head + (4 + width) * n ..];
    const estimates = rest[0..n];
    rest = rest[n..];
    const details = upkeep.take(Detail, &rest, h.count) orelse return false;
    // Only the aggregate plant's dock stores spoil. Allocate its final
    // losses by the same lot ownership as the other manufactured goods.
    var spoiled = region.spoiled;
    for (parts) |item| {
        for (rest[0..n]) |loss| spoiled[item] += loss;
        rest = rest[n..];
    }

    for (sites, details, rows, estimates, 0..) |*s, extra, *row, *estimate, j| {
        if (!quote(s, &rest, renewal, h.terms.year)) return false;
        const stock = if (local) |stores| &stores[j].stock else &region.stock;
        s.held = stock[material];
        s.used = if (local) |stores| stores[j].used[material] else region.used[material];
        s.energy = stock[2];
        s.fuel = stock[4];
        if (extra.warrant >= 0) {
            const paid = @max(0, civil);
            s.civil = if (!pooled) paid else if (h.warrant != 0) (paid * extra.warrant) / h.warrant else 0;
        }
        var house = std.mem.zeroes(home.Site);
        house.city = s.city;
        house.eligible = extra.household;
        house.population = s.population;
        house.capacity = s.assets.capacity;
        house.day = s.assets.day;
        house.built = s.assets.housing_built;
        house.units = 1; // empty vintages are entered with built == day
        house.opening = extra.opening;
        house.cost = region.prices.cost[material];
        house.price = price;
        estimate.* = house.estimate(h.dwelling, h.terms.year);
        row[0] = s.held;
        row[1] = s.due;
        row[3] = estimate.*;
    }
    if (rest.len != 0) return false;
    if (pooled) {
        if (!@import("regionalMaterials.zig").reserve(book)) return false;
    } else book[0] = 0;

    for (sites, details, rows, 0..) |*s, extra, *row, j| {
        if (book[0] != 0) {
            // Preserve actual ownership and the temporary spending limit.
            // The final draw depends on the projects that receive funding.
            s.held = row[1];
            row[1] = s.used;
            row[2] = s.held;
        }
        s.price = 0;
        if (s.assets.unmanned == 0 and s.abandoned == 0) {
            const stock = if (local) |stores| &stores[j].stock else &region.stock;
            const used = if (local) |stores| &stores[j].used else &region.used;
            var demand: f64 = 0;
            for (h.terms.mass, 0..) |mass, i| {
                if (i == 2) continue;
                const held = if (i == material) s.held else stock[i];
                const loss = if (i < 5) extra.spoiled[i] else if (local) |stores| spoiled[i] * stores[j].portion[i] else spoiled[i];
                demand += mass * (@max(0, used[i] - loss) + @max(0, held) / 60);
            }
            s.priceHandling(&h.terms, demand);
        }
        s.repair();
    }
    return true;
}

test "monthly upkeep reads renewed equipment, metered losses, dock losses and the new material quote" {
    try std.testing.expectEqual(46, head);
    try std.testing.expectEqual(40, width);
    try std.testing.expectEqual(57, fixed);
    var data: [head + fixed + 4]f64 = @splat(0);
    const h: *Header = @ptrCast(&data);
    h.count = 1;
    h.terms.year = 365;
    h.terms.price = 0.004;
    h.terms.mass[3] = 2;
    h.terms.mass[34] = 1;
    h.dwelling = 0.25;
    const s = &(assets(&data, 1) orelse unreachable)[0];
    s.assets.factories = 1;
    s.assets.capacity = 600;
    s.city = 1;
    s.population = 600;
    s.automation = 1;
    s.plant = 1;
    s.metal = 1000;
    s.capital = 1;
    const extra: *Detail = @ptrCast(data[head + 4 + width + 1 ..].ptr);
    extra.household = 1;
    extra.spoiled[3] = 5;
    data[head + fixed - 4] = 3;
    data[head + fixed ..].* = .{ 1, 0, 1, 1 };
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 1;
    r.used[3] = 12;
    r.used[34] = 9;
    r.spoiled[34] = 1;
    r.prices.cost[material] = 2;
    r.stock[material] = 4;
    try std.testing.expect(!run(&data, &r, &.{}, &.{0}, 10, 4));
    try std.testing.expect(run(&data, &r, &.{}, &.{ 0, 2 }, 10, 4));
    try std.testing.expectEqual(19.0, s.demand);
    try std.testing.expectEqual(0.125, (homes(&data, 1) orelse unreachable)[0]);
    try std.testing.expectEqual(0, (lots(&data, 1) orelse unreachable).len);
    try std.testing.expectEqual(4 - s.due, s.held);
    try std.testing.expectEqual(s.used, s.due);
    try std.testing.expectEqual(0, damage(&data, 0).?);
    try std.testing.expect(damage(&data, 1) == null);
    try std.testing.expectApproxEqAbs(0.2 * (1000 * (1.45 / 270.0) * 0.105 * 2.1) / 6.7, s.due, 1e-14);
    try std.testing.expect(!run(data[0 .. head + fixed], &r, &.{}, &.{}, 0, 0));
}

test "monthly upkeep reserves only available material before handling, repair and a cancelled build" {
    var data: [head + 2 * fixed]f64 = @splat(0);
    const h: *Header = @ptrCast(&data);
    h.count = 2;
    h.terms.year = 365;
    h.terms.price = 0.004;
    h.terms.mass[material] = 1;
    h.warrant = 200;
    h.works = 10;
    data[head + 2] = h.works;
    const sites = assets(&data, 2) orelse unreachable;
    for (sites) |*s| {
        s.city = 1;
        s.population = 600;
        s.plant = 1;
        s.automation = 1;
        s.capital = 1;
    }
    sites[0].assets.capacity = 600;
    sites[0].damage = 0.75;
    sites[0].metal = 1000;
    sites[0].maintenance_paid = 1;
    sites[0].maintenance_fuel = 4;
    data[head + 2 * (4 + width + 1) + 2] = 50;
    var local = std.mem.zeroes([2]allocation_table.Site);
    local[1].stock[material] = 6;
    local[1].used[material] = 2;
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 2;
    r.is_district = 1;
    try std.testing.expect(!run(&data, &r, &.{}, &.{}, 12, 1));
    try std.testing.expect(maintain(h, &data, 2, &r, &local, &.{}, 12, 1));
    try std.testing.expectApproxEqAbs(0.1, sites[0].demand, 1e-14);
    try std.testing.expectEqual(2, sites[1].demand);
    try std.testing.expectEqual(3, sites[0].civil);
    try std.testing.expectEqual(0.72, damage(&data, 0).?);
    const book = lots(&data, 2) orelse unreachable;
    try std.testing.expectEqual(8, book.len);
    try std.testing.expectEqual(0, book[0]);
    try std.testing.expectEqual(6, book[4]);
    book[3] = sites[0].held;
    book[7] = sites[1].held;
    try std.testing.expect(@import("regionalMaterials.zig").settle(book));
    try std.testing.expectApproxEqAbs(6 - sites[0].due, book[4], 1e-14);
    try std.testing.expectApproxEqAbs(2 + sites[0].due, book[5], 1e-14);
}
