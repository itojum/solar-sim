const std = @import("std");
const economy = @import("economy.zig");
const allocation_table = @import("siteAllocation.zig");

const first_factory = 15;
const Factory = extern struct {
    item: f64,
    rate: f64,
    cluster: f64,
};
const Site = extern struct {
    count: f64,
    lines: f64,
    factories: [40 - first_factory]Factory,
};
pub const site_words = @sizeOf(Site) / @sizeOf(f64);

// Measure actual local supply, including the intermediates of this batch.
// Utility inputs do not train the network. Idle factories still lose depth.
fn learn(factory: *Factory, output: f64, made: *const [40]f64, recipe: []const economy.Pair, lines: f64) void {
    var links: usize = 0;
    var local: f64 = 0;
    if (output > 0) {
        for (recipe) |pair| {
            if (pair.key < 5) continue;
            const j: usize = @intFromFloat(pair.key);
            links += 1;
            local += @min(1, made[j] / (output * pair.value));
        }
    }
    const depth = @min(1, output / @max(1e-6, 1.25 * factory.rate * lines));
    const supply = if (links == 0) 0 else local / @as(f64, @floatFromInt(links));
    const target = depth * (0.45 + 0.35 * supply + 0.2 * @min(1, lines / 1500));
    const old = factory.cluster;
    factory.cluster = old + (target - old) * @as(f64, if (target > old) 0.035 else 0.015);
}

pub fn run(region: *economy.Region, data: []f64, entries: []const economy.Pair, first_pair: usize, allocation: []f64) bool {
    if (data.len % site_words != 0 or first_pair > entries.len) return false;
    const sites: []Site = @ptrCast(data);
    if (@as(f64, @floatFromInt(sites.len)) != region.dock_count) return false;
    for (sites, 0..) |*site, s| {
        if (!(site.count >= 0 and site.count <= 40 - first_factory) or @floor(site.count) != site.count) return false;
        if (site.count == 0) continue;
        // Standalone factories learn before emergency oxygen is added.
        // A joint run learns after that oxygen has been assigned to sites.
        const made = if (region.is_district == 0) &region.made else allocation_table.made(allocation, s) orelse return false;
        const count: usize = @intFromFloat(site.count);
        for (site.factories[0..count]) |*factory| {
            if (!(factory.item >= first_factory and factory.item < 40) or @floor(factory.item) != factory.item) return false;
            const item: usize = @intFromFloat(factory.item);
            // closeRegion already validated all pair keys and the absolute
            // recipe endpoints. The slice excludes oxygen and dock entries.
            const begin: usize = @intFromFloat(region.recipe_end[item - 1]);
            const end: usize = @intFromFloat(region.recipe_end[item]);
            if (begin < first_pair or end < begin or end > entries.len) return false;
            learn(factory, made[item], made, entries[begin..end], site.lines);
        }
    }
    return true;
}

test "use this region's actual industrial inputs and decay idle equipment" {
    var region = std.mem.zeroes(economy.Region);
    region.dock_count = 1;
    const entries = [_]economy.Pair{
        .{ .key = 6, .value = 1 }, // Another region.
        .{ .key = 2, .value = 50 },
        .{ .key = 7, .value = 3 },
        .{ .key = 14, .value = 2 },
    };
    region.recipe_end[14] = 1;
    region.recipe_end[15] = 4;
    region.recipe_end[16] = 4;
    region.made[7] = 60;
    region.made[14] = 10;
    region.made[15] = 10;
    var data: [site_words]f64 = @splat(0);
    data[0..8].* = .{ 2, 750, 15, 0.02, 0.1, 16, 1, 0.8 };
    try std.testing.expect(run(&region, &data, &entries, 1, &.{}));
    const target: f64 = (10.0 / (1.25 * 0.02 * 750)) * (0.45 + 0.35 * 0.75 + 0.2 * 0.5);
    try std.testing.expectApproxEqAbs(0.1 + (target - 0.1) * 0.035, data[4], 1e-15);
    try std.testing.expectEqual(0.8 - 0.8 * 0.015, data[7]);
    try std.testing.expect(!run(&region, &data, &entries, 2, &.{}));
}

test "ignore a previous month's unused rows and reject unknown factories" {
    var region = std.mem.zeroes(economy.Region);
    region.dock_count = 1;
    var data: [site_words]f64 = @splat(0);
    data[2] = 40;
    try std.testing.expect(run(&region, &data, &.{}, 0, &.{}));
    data[0] = 1;
    try std.testing.expect(!run(&region, &data, &.{}, 0, &.{}));
    try std.testing.expect(!run(&region, data[1..], &.{}, 0, &.{}));
}
