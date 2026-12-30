const std = @import("std");
const environment = @import("environmentMonth.zig");
const economy = @import("economy.zig");
const allocation = @import("siteAllocation.zig");
const projects = @import("monthlyProjects.zig");

// Ore item 1 is read from each site's daily meter before the monthly run.
const monthly = [_]usize{ 7, 9, 10, 11, 12, 13, 14 };
const Book = struct {
    data: []f64,
    sites: []environment.Site,
    output: []environment.Ore,
};

fn book(global: []f64) ?Book {
    if (global.len < 2 or global[1] != 0) return null;
    const width = @sizeOf(environment.Ore) / 8;
    const n = environment.index(global[0], (global.len - 2) / width + 1) orelse return null;
    const at = global.len - n * width;
    const data = global[2..at];
    const rows = environment.table(data) orelse return null;
    if (rows.sites.len != n) return null;
    return .{ .data = data, .sites = rows.sites, .output = @ptrCast(global[at..]) };
}

pub fn apply(global: []f64, links: []const f64, region: *const economy.Region, sites: []const f64, development: []const f64) bool {
    if (global.len == 0) return links.len == 0;
    if (@as(f64, @floatFromInt(links.len)) != region.dock_count) return false;
    const rows = book(global) orelse return false;
    const local = if (region.is_district != 0) allocation.stores(sites, links.len) orelse return false else null;
    for (links, 0..) |link, i| {
        const s = &rows.sites[environment.index(link, rows.sites.len) orelse return false];
        if (s.record != 0) return false;
        s.record = -1; // Until the survey starts, reject duplicate local links.
        const made = if (local) |stores| &stores[i].output else &region.made;
        for (monthly, 1..) |id, k| s.output[k] = made[id];
        if (projects.result(development, i)) |p| {
            s.global = if (p.installed[2] != 0) 1 else 0;
            if (p.released != 0) s.release = p.release;
        }
    }
    return true;
}

pub fn run(global: []f64) bool {
    if (global.len == 0) return true;
    const rows = book(global) orelse return false;
    // The shared survey overwrites each output with its new digging factor.
    // Retain the actual tonnes until TS posts the local plant results.
    for (rows.sites, rows.output) |*s, *out| out.* = s.output;
    if (!environment.close(rows.data)) return false;
    global[1] = 1;
    return true;
}

test "reverse regional order preserves daily metal, allocated ore and post-project releases" {
    const build = @import("projectBuild.zig");
    var data: [2 + 21 + 97 + 2 * (28 + 8)]f64 = @splat(0);
    data[0] = 2;
    data[2..7].* = .{ 1, 1.49e8, 30, 8, 0 };
    data[7..23].* = @splat(100);
    data[23] = 1;
    data[25] = 9.81;
    const world = book(&data) orelse unreachable;
    for (world.sites) |*s| {
        s.plant = 1;
        s.colony = 1;
    }
    world.sites[0].output[0] = 3;
    world.sites[1].output[0] = 4;
    world.sites[1].longitude = 70;
    var region = std.mem.zeroes(economy.Region);
    region.dock_count = 2;
    region.is_district = 1;
    region.made[9] = 35;
    var sites: [172 + 2 * @sizeOf(allocation.Site) / 8]f64 = @splat(0);
    sites[0] = 2;
    sites[5] = 1;
    const stores: []allocation.Site = @ptrCast(sites[172..]);
    stores[0].output[9] = 30;
    stores[1].output[9] = 5;
    const at = (@sizeOf(build.Catalog) + @sizeOf(build.Journal)) / 8;
    var development: [at + @sizeOf(build.Site) / 8]f64 = @splat(0);
    const project: *build.Site = @ptrCast(&development[at]);
    project.installed[2] = 1;
    project.released = 1;
    project.release = 450;
    try std.testing.expect(!apply(&data, &.{ 2, 1 }, &region, &sites, &development));
    try std.testing.expect(apply(&data, &.{ 1, 0 }, &region, &sites, &development));
    try std.testing.expect(!apply(&data, &.{ 1, 0 }, &region, &sites, &development));
    try std.testing.expect(run(&data));
    try std.testing.expect(!run(&data));
    try std.testing.expectEqual(1, data[1]);
    const body = &(environment.table(world.data) orelse unreachable).bodies[0];
    try std.testing.expectEqual(7, body.total[0]);
    try std.testing.expectEqual(35, body.total[2]);
    try std.testing.expectEqual(5, body.local[4][2]);
    try std.testing.expectEqual(30, body.local[5][2]);
    try std.testing.expectEqual(3, world.output[0][0]);
    try std.testing.expectEqual(30, world.output[1][2]);
    try std.testing.expectEqual(0, world.sites[0].consumed);
    try std.testing.expectEqual(1, world.sites[1].consumed);
    try std.testing.expectEqual(1, world.sites[0].publish);
    try std.testing.expectEqual(13.5 * (1 - @as(f64, 0.00009) / 9.81 * 1.6), body.climate.water);
}
