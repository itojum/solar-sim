const std = @import("std");
const economy = @import("economy.zig");
const projects = @import("monthlyProjects.zig");
const allocation = @import("siteAllocation.zig");
const recycling = @import("reclaimMonth.zig");

const Row = extern struct {
    state: f64, // 0 skipped, 1 after project, 2 ready, 3 no grid
    local: f64,
    energy: f64,
    used: f64,
    inputs: f64,
    metal: f64,
    copper: f64,
    resin: f64,
    grade: f64,
    work: recycling.Site,
};
const width = @sizeOf(Row) / 8;

pub fn energy(data: []const f64, site: usize) ?[3]f64 {
    const work = receipt(data, site) orelse return null;
    return .{ work.energy, work.used, work.inputs };
}

pub fn receipt(data: []const f64, site: usize) ?*const recycling.Site {
    if (data.len % width != 0 or site >= data.len / width) return null;
    const rows: []const Row = @ptrCast(data);
    const row = &rows[site];
    if (row.state != 2) return null;
    return &row.work;
}

fn newGrade(grades: []const f64) ?f64 {
    if (grades.len < 2) return null;
    const count = grades[0];
    if (!(count >= 0 and count <= @as(f64, @floatFromInt((grades.len - 2) / 3))) or @floor(count) != count) return null;
    const lots: []const [3]f64 = @ptrCast(grades[2..][0 .. 3 * @as(usize, @intFromFloat(count))]);
    for (lots) |lot| {
        if (lot[0] == 18) return lot[2];
        if (lot[0] > 18) break;
    }
    return null;
}

// A project spends power, copper and alloy first. The receipt uses that
// actual stock, the new prices, and the grade of this month's mixed resin.
pub fn run(data: []f64, region: *const economy.Region, sites: []const f64, development: []const f64, next: *const [40]f64, grades: []const f64) bool {
    if (data.len % width != 0) return false;
    const rows: []Row = @ptrCast(data);
    if (region.dock_count != @as(f64, @floatFromInt(rows.len))) return false;
    const grade = if (region.made[18] > 0) newGrade(grades) else null;
    for (rows, 0..) |*row, j| {
        if (row.state == 0) continue;
        if (row.state != 1 and row.state != 3) return false;
        const local = if (region.is_district != 0) allocation.siteRow(sites, j) orelse return false else null;
        const stock = if (local) |b| &b.stock else &region.stock;
        const project = if (row.state == 1) projects.result(development, j) orelse {
            row.state = 0;
            continue;
        } else null;
        const s = &row.work;
        if (project) |built| {
            const power = &built.stock[2];
            row.local = power.local;
            row.energy = power.quantity;
            row.used = power.used;
            row.inputs = power.inputs;
        } else {
            row.local = stock[2];
            row.energy = stock[2];
            row.used = if (local) |b| b.used[2] else region.used[2];
            row.inputs = if (local) |b| b.inputs[2] else region.inputs[2];
        }
        s.stock = row.local;
        s.energy = row.energy;
        s.used = row.used;
        s.inputs = row.inputs;
        row.state = 2;
        if (s.retired == 0) continue;
        row.metal = if (project) |built| built.stock[1].local else stock[1];
        row.copper = if (project) |built| built.stock[6].quantity else stock[9];
        row.resin = stock[18];
        row.grade = grade orelse s.grade;
        s.grade = row.grade;
        s.made = if (local) |b| b.output[24] else region.made[24];
        s.available = if (local) |b| b.available[24] else region.available[24];
        s.metal.held = row.metal;
        s.copper.held = row.copper;
        s.resin.held = row.resin;
        inline for (.{ &s.copper, &s.resin }, .{ 9, 18 }) |lot, item| {
            lot.target = if (local) |b| b.target[item] else region.demand.target[item];
            lot.price = next[item];
            lot.unit = region.unit_cost[item];
            lot.embedded = region.embedded[item];
            lot.freight = region.freight[item];
        }
        s.reclaim();
    }
    return true;
}

test "monthly reclaim uses project balances and publishes net power for the academy" {
    try std.testing.expectEqual(69, width);
    const project = @import("projectBuild.zig");
    const start = (@sizeOf(project.Journal) + @sizeOf(project.Catalog)) / 8;
    var development: [start + @sizeOf(project.Site) / 8]f64 = @splat(0);
    const built: *project.Site = @ptrCast(development[start..].ptr);
    built.stock[2].quantity = 9.3;
    built.stock[2].local = 9.3;
    built.stock[2].used = 5;
    built.stock[2].inputs = 2;
    built.stock[1].local = 99;
    built.stock[6].quantity = 20;
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 1;
    r.demand.target[9] = 100;
    r.demand.target[18] = 100;
    r.stock[18] = 12;
    r.made[18] = 1;
    const next: [40]f64 = @splat(10);
    var data: [width]f64 = @splat(0);
    const row: *Row = @ptrCast(&data);
    const s = &row.work;
    row.state = 1;
    s.eligible = 1;
    s.colony = 1;
    s.retired = 100;
    s.metal_target = 100;
    s.reserve = 10;
    s.workers = 1;
    s.rate = 1;
    s.trained = 1;
    s.navigation = 2;
    s.price = 1;
    s.has_cost = 1;
    s.has_embedded = 1;
    s.grade = 1;
    try std.testing.expect(energy(&data, 0) == null);
    try std.testing.expect(run(&data, &r, &.{}, &development, &next, &.{ 1, 0, 18, 1.1, 1.05 }));
    try std.testing.expectApproxEqAbs(20.4, s.copper.held, 1e-12);
    try std.testing.expectApproxEqAbs(17, s.resin.held, 1e-12);
    try std.testing.expectApproxEqAbs(1.05 + (0.82 - 1.05) * (5.0 / 17.0), s.grade, 1e-12);
    try std.testing.expectEqual(100, s.metal.held);
    const meter = energy(&data, 0).?;
    try std.testing.expectApproxEqAbs(4.1, meter[0], 1e-12);
    try std.testing.expectApproxEqAbs(10.2, meter[1], 1e-12);
    try std.testing.expectApproxEqAbs(7.2, meter[2], 1e-12);
    try std.testing.expect(energy(&data, 1) == null);
    try std.testing.expect(!run(data[1..], &r, &.{}, &development, &next, &.{}));
    row.state = 1;
    try std.testing.expect(run(&data, &r, &.{}, &.{}, &next, &.{}));
    try std.testing.expect(energy(&data, 0) == null);
    // A gridless store has no intervening project and no project record.
    @memset(&data, 0);
    row.state = 3;
    r.stock[2] = 30;
    r.used[2] = 2;
    r.inputs[2] = 1;
    try std.testing.expect(run(&data, &r, &.{}, &.{}, &next, &.{}));
    try std.testing.expectEqual([3]f64{ 30, 2, 1 }, energy(&data, 0).?);
}
