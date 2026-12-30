const std = @import("std");
const academy = @import("academyClose.zig");
const economy = @import("economy.zig");
const allocation = @import("siteAllocation.zig");
const repairs = @import("monthlyUpkeep.zig");
const projects = @import("monthlyProjects.zig");
const reclaim = @import("monthlyReclaim.zig");

// The two opening balances stay intact until TS has posted every earlier
// operation on this site, even when the academy consumes the entire stock.
const Row = extern struct {
    site: f64,
    power: [3]f64,
    components: [3]f64,
    campus: academy.Campus,
};
const width = @sizeOf(Row) / 8;

// Read the final meter, after both research and teaching. Missing rows
// leave the project's or the recycler's electricity balance unchanged.
pub fn consumption(data: []const f64, site: usize, comptime item: enum { power, components }) ?[2]f64 {
    if (data.len == 0) return null;
    const n = academy.count(data[0], data.len - 1) orelse return null;
    var rest = data[1 + n ..];
    const id: f64 = @floatFromInt(site);
    while (rest.len >= width) {
        const row: *const Row = @ptrCast(rest.ptr);
        if (row.site > id) return null;
        const a = &row.campus;
        if (row.site == id) return switch (item) {
            .power => .{ a.power_supply.stock, a.power_supply.used },
            .components => .{ a.components.stock, a.components.used },
        };
        const jobs = academy.count(a.jobs, rest.len - width) orelse return null;
        rest = rest[width + jobs ..];
    }
    return null;
}

pub fn run(data: []f64, region: *const economy.Region, sites: []const f64, development: []const f64, recycling: []const f64, upkeep: []const f64, component_price: f64) bool {
    if (data.len == 0) return true;
    const n = academy.count(data[0], data.len - 1) orelse return false;
    const thresholds = data[1..][0..n];
    var rest = data[1 + n ..];
    var first: usize = 0;
    while (rest.len != 0) {
        if (rest.len < width) return false;
        const row: *Row = @ptrCast(rest.ptr);
        const a = &row.campus;
        const jobs = academy.count(a.jobs, rest.len - width) orelse return false;
        const i = academy.count(row.site, upkeep.len) orelse return false;
        if (i < first or row.site >= region.dock_count) return false;
        first = i + 1;
        a.damage = repairs.damage(upkeep, i) orelse return false;
        const local = if (region.is_district != 0) allocation.siteRow(sites, i) orelse return false else null;
        const stock = if (local) |s| &s.stock else &region.stock;
        const used = if (local) |s| &s.used else &region.used;
        const inputs = if (local) |s| &s.inputs else &region.inputs;
        row.components = .{ stock[24], used[24], inputs[24] };
        // Projects and reclamation spend electricity in that order.
        // Neither changes the supply of electronic components.
        if (reclaim.energy(recycling, i)) |e| {
            row.power = e;
        } else if (projects.result(development, i)) |p| {
            const e = p.stock[2];
            row.power = .{ e.quantity, e.used, e.inputs };
        } else {
            row.power = .{ stock[2], used[2], inputs[2] };
        }
        a.power_supply.stock = row.power[0];
        a.power_supply.used = row.power[1];
        a.power_supply.inputs = row.power[2];
        a.components.stock = row.components[0];
        a.components.price = component_price;
        a.components.used = row.components[1];
        a.components.inputs = row.components[2];
        academy.settle(a, thresholds, rest[width..][0..jobs]);
        rest = rest[width + jobs ..];
    }
    return true;
}

test "funded campus uses post-recycling energy, repaired damage and the new component price" {
    try std.testing.expectEqual(61, width);
    var upkeep: [46 + 57]f64 = @splat(0);
    upkeep[44] = 1;
    (repairs.assets(&upkeep, 1) orelse unreachable)[0].damage = 0.25;
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 1;
    r.stock[2] = 50;
    r.stock[24] = 5;
    r.used[24] = 3;
    r.inputs[24] = 1;
    var receipt: [9 + @sizeOf(@import("reclaimMonth.zig").Site) / 8]f64 = @splat(0);
    receipt[0] = 2;
    const recycled: *@import("reclaimMonth.zig").Site = @ptrCast(&receipt[9]);
    recycled.energy = 0.9;
    recycled.used = 8;
    recycled.inputs = 6;
    var data: [1 + width]f64 = @splat(0);
    const row: *Row = @ptrCast(&data[1]);
    const a = &row.campus;
    a.force = 1000;
    a.lab.workers = 100;
    a.lab.jobs = 100;
    a.lab.trained = 100;
    a.allowance = 250;
    a.power_supply.price = 2;
    try std.testing.expect(run(&data, &r, &.{}, &.{}, &receipt, &upkeep, 10));
    try std.testing.expectEqualSlices(f64, &.{ 0.9, 8, 6 }, &row.power);
    try std.testing.expectEqualSlices(f64, &.{ 5, 3, 1 }, &row.components);
    try std.testing.expectEqual(0.25, a.damage);
    try std.testing.expectApproxEqAbs(0.5, a.uptime, 1e-12);
    try std.testing.expectApproxEqAbs(1.86, a.spent, 1e-12);
    try std.testing.expectApproxEqAbs(8.9, a.power_supply.used, 1e-12);
    try std.testing.expectApproxEqAbs(1.006, a.components.inputs, 1e-12);
    const meter = consumption(&data, 0, .components).?;
    try std.testing.expectApproxEqAbs(4.994, meter[0], 1e-12);
    try std.testing.expectApproxEqAbs(3.006, meter[1], 1e-12);
    try std.testing.expect(consumption(&data, 1, .components) == null);
    try std.testing.expect(!run(data[0..width], &r, &.{}, &.{}, &.{}, &upkeep, 10));
    row.site = 1;
    try std.testing.expect(!run(&data, &r, &.{}, &.{}, &.{}, &upkeep, 10));
}
