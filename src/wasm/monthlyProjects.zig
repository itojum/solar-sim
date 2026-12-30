const std = @import("std");
const economy = @import("economy.zig");
const projects = @import("projectBuild.zig");
const allocation = @import("siteAllocation.zig");
const repairs = @import("monthlyUpkeep.zig");

const Link = projects.Journal;
pub const ids = [_]usize{ 0, 1, 2, 4, 5, 6, 9, 10, 16, 22, 23, 39 };
const header = @sizeOf(projects.Catalog) / 8;
const width = (@sizeOf(projects.Site) + @sizeOf(Link)) / 8;

fn index(value: f64, limit: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(limit))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}

// Sorted local site IDs let recycling and the academy read the final
// stocks directly without copying the entire project inventory back.
pub fn result(data: []const f64, site: usize) ?*const projects.Site {
    if (data.len <= header or (data.len - header) % width != 0) return null;
    const n = (data.len - header) / width;
    const size = n * (@sizeOf(Link) / 8);
    const links: []const Link = @ptrCast(data[0..size]);
    const rows: []const projects.Site = @ptrCast(data[size + header ..]);
    const key: f64 = @floatFromInt(site);
    var lo: usize = 0;
    var hi = n;
    while (lo < hi) {
        const mid = lo + (hi - lo) / 2;
        if (links[mid].site == key) return &rows[mid];
        if (links[mid].site < key) lo = mid + 1 else hi = mid;
    }
    return null;
}

// Use the local, post-production warehouse. Maintenance and residential
// repairs only consume building materials, which are not project inputs.
pub fn run(data: []f64, region: *const economy.Region, sites: []const f64, renewal: []const f64, upkeep: []const f64) bool {
    if (data.len <= header or (data.len - header) % width != 0) return false;
    const n = (data.len - header) / width;
    const size = n * (@sizeOf(Link) / 8);
    const links: []Link = @ptrCast(data[0..size]);
    const rows: []projects.Site = @ptrCast(data[size + header ..]);
    var first: usize = 0;
    for (links, rows) |*link, *row| {
        const i = index(link.site, upkeep.len) orelse return false;
        if (i < first) return false;
        first = i + 1;
        row.damage = repairs.damage(upkeep, i) orelse return false;
        if (link.balance != -1) row.cash = renewal[index(link.balance, renewal.len) orelse return false];
        link.opening = row.cash;
        row.private = 0; // TS adds the investment to intervening housing orders.
        const local = if (region.is_district != 0) allocation.siteRow(sites, i) orelse return false else null;
        for (&row.stock, ids) |*item, id| {
            item.quantity = if (local) |s| s.stock[id] else region.stock[id];
            item.used = if (local) |s| s.used[id] else region.used[id];
            item.inputs = if (local) |s| s.inputs[id] else region.inputs[id];
            if (id < 5) item.local = item.quantity else item.price = region.unit_cost[id];
        }
    }
    return projects.post(data[size..], links);
}

test "project section cannot point to a neighbour's account or stock" {
    var data: [header + width]f64 = @splat(0);
    var r = std.mem.zeroes(economy.Region);
    try std.testing.expect(!run(data[1..], &r, &.{}, &.{}, &.{}));
    try std.testing.expect(!run(&data, &r, &.{}, &.{}, &.{}));
    try std.testing.expect(index(0.5, 1) == null);
    try std.testing.expect(index(1, 1) == null);
}
