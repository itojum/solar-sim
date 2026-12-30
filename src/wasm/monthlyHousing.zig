const std = @import("std");
const economy = @import("economy.zig");
const upkeep_table = @import("monthlyUpkeep.zig");
const Asset = @import("siteUpkeep.zig").Site;
const housing = @import("homeUpkeep.zig");
const materials = @import("regionalMaterials.zig");
const material = 33;

const Site = extern struct {
    groups: f64,
    condition: f64,
    held: f64,
    used: f64,
    paid: f64,
};
const width = @sizeOf(Site) / 8;

// With intervening work, return the local order and leave the physical
// warehouse split to the closing ledger after actual purchases. The repair
// pass owns the warehouse limits and the housing estimates. Residents buy
// from what is left at this month's sale price, not next month's quote.
fn close(data: []f64, assets: []const Asset, due: []const f64, lots: []f64, sale: f64, next_price: f64, local: bool) bool {
    const count = assets.len;
    const end = 1 + width * count;
    if (data.len < end or (data.len - end) % 2 != 0 or !(data[0] > 0)) return false;
    if (due.len != count or (lots.len != 0 and lots.len != count * 4)) return false;
    const sites: []Site = @ptrCast(data[1..end]);
    var groups: []housing.Group = @ptrCast(data[end..]);
    for (assets, sites, due, 0..) |asset, *site, estimate, j| {
        if (!(site.groups >= 0 and site.groups <= @as(f64, @floatFromInt(groups.len))) or @floor(site.groups) != site.groups) return false;
        const n: usize = @intFromFloat(site.groups);
        var home = std.mem.zeroes(housing.Site);
        home.city = asset.city;
        home.population = asset.population;
        home.capacity = asset.assets.capacity;
        home.price = next_price;
        home.sale = sale;
        home.condition = site.condition;
        home.held = asset.held;
        home.used = asset.used;
        home.due = estimate;
        home.buy(data[0], groups[0..n]);
        groups = groups[n..];
        site.condition = home.condition;
        site.paid = home.paid;
        if (local) {
            // A prior build may have taken some material. The quote remains
            // valid while the offered lot and household budgets still fit.
            const price = if (sale != 0 and !std.math.isNan(sale)) sale else next_price;
            site.held = if (home.paid > 0) @min(asset.held, home.paid / price) else 0;
            site.used = @max(site.held, @min(estimate, asset.held));
        } else {
            site.held = home.held;
            site.used = home.used;
        }
        if (lots.len != 0) lots[4 * j + 3] = home.held;
    }
    if (groups.len != 0) return false;
    if (lots.len != 0) {
        // Charge only actual purchases to the physical warehouses, including
        // those which supplied material to another site in the district.
        if (!materials.settle(lots)) return false;
        for (sites, 0..) |*site, j| {
            site.held = lots[4 * j];
            site.used = lots[4 * j + 1];
        }
    }
    return true;
}

pub fn run(data: []f64, region: *economy.Region, upkeep: []f64, next_price: f64, local: bool) bool {
    if (data.len == 0) return true;
    if (!(region.dock_count > 0 and region.dock_count <= @as(f64, @floatFromInt(data.len / width))) or @floor(region.dock_count) != region.dock_count) return false;
    const count: usize = @intFromFloat(region.dock_count);
    const assets = upkeep_table.assets(upkeep, count) orelse return false;
    const due = upkeep_table.homes(upkeep, count) orelse return false;
    const lots = upkeep_table.lots(upkeep, count) orelse return false;
    return close(data, assets, due, if (local) lots[0..0] else lots, region.price[material], next_price, local);
}

test "debit the home at the sale price and charge warehouses only for paid repairs" {
    var assets = std.mem.zeroes([2]Asset);
    assets[0].city = 1;
    assets[0].population = 1000;
    assets[0].assets.capacity = 1000;
    assets[0].held = 1; // Two units of a three-unit limit already went to repairs.
    assets[0].used = 3;
    const due = [_]f64{ 2, 0 };
    var lots = [_]f64{ 0.5, 1, 3, 0, 5, 2, 0, 0 };
    var data = [_]f64{
        0.25,
        2,
        0.7,
        0,
        0,
        0,
        0,
        0.8,
        0,
        0,
        0,
        9,
        4,
        1,
        2,
    };
    try std.testing.expect(close(&data, &assets, &due, &lots, 2, 8, false));
    // Only half a credit is available. A quarter unit is purchased.
    try std.testing.expectEqual(0.5, data[5]);
    try std.testing.expectEqual(8.5, data[11]);
    try std.testing.expectEqual(1, data[13]);
    try std.testing.expectApproxEqAbs(0.7 - 1.0 / 600.0 + 1.25 * 0.25 / 250.0, data[2], 1e-15);
    try std.testing.expectEqual(0.8, data[7]);
    try std.testing.expectEqualSlices(f64, &.{ 0, 1.5 }, data[3..5]);
    try std.testing.expectEqualSlices(f64, &.{ 3.25, 3.75, 0 }, data[8..11]);
}

test "use the new price only without a sale quote and charge wear even with no buyers" {
    var asset = std.mem.zeroes(Asset);
    asset.city = 1;
    asset.population = 600;
    asset.held = 1;
    asset.used = 2;
    var data = [_]f64{ 0.25, 1, 0.9, 0, 0, 0, 100, 10 };
    try std.testing.expect(close(&data, &.{asset}, &.{3}, &.{}, 0, 4, false));
    try std.testing.expectEqualSlices(f64, &.{ 0, 3, 4, 96 }, data[3..7]);
    data[1] = 0;
    data[2] = 0.6001;
    try std.testing.expect(close(data[0..6], &.{asset}, &.{0}, &.{}, 0, 4, false));
    try std.testing.expectEqualSlices(f64, &.{ 0.6, 1, 2, 0 }, data[2..6]);
    try std.testing.expect(!close(&data, &.{asset}, &.{0}, &.{}, 0, 4, false));
    data[1] = 2;
    try std.testing.expect(!close(&data, &.{asset}, &.{0}, &.{}, 0, 4, false));
    var region = std.mem.zeroes(economy.Region);
    region.dock_count = 1;
    try std.testing.expect(!run(&data, &region, &.{}, 4, false));
}

test "interleaved construction keeps actual withdrawals separate from the required material" {
    var asset = std.mem.zeroes(Asset);
    asset.city = 1;
    asset.population = 600;
    asset.held = 5;
    asset.used = 2;
    var data = [_]f64{ 0.25, 1, 0.9, 0, 0, 0, 30, 10 };
    try std.testing.expect(close(&data, &.{asset}, &.{3}, &.{}, 4, 5, true));
    try std.testing.expectEqualSlices(f64, &.{ 0.5, 3, 2, 28 }, data[3..7]);
}
