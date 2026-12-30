const std = @import("std");
const maintenance = @import("monthlyUpkeep.zig");
const payment = @import("buildPayment.zig");
const Site = @import("siteUpkeep.zig").Site;

fn index(x: f64, end: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(end))) or @floor(x) != x) return null;
    return @intFromFloat(x);
}

// The four columns are reused for the final warehouse settlement.
pub fn run(rows: []f64, stock: []f64, upkeep: []f64, work: []const f64, renewal: []const f64, price: f64) bool {
    if (stock.len == 0) return rows.len == 0;
    const sites = maintenance.assets(upkeep, stock.len / 4) orelse return false;
    return charge(rows, stock, sites, work, renewal, price);
}

fn charge(rows: []f64, stock: []f64, sites: []const Site, work: []const f64, renewal: []const f64, price: f64) bool {
    if (stock.len != 4 * sites.len) return false;
    for (sites, 0..) |s, i| {
        const k = 4 * i;
        const kit = stock[k];
        const room = @max(0, @min(stock[k + 1] - s.civil, stock[k + 2]));
        stock[k] = s.held;
        stock[k + 1] = s.used;
        stock[k + 2] = kit;
        stock[k + 3] = room;
    }
    var rest = rows;
    while (rest.len > 0) {
        if (rest.len < 25) return false;
        const i = index(rest[0], sites.len) orelse return false;
        const at = index(rest[1], work.len) orelse return false;
        const parties = index(rest[3], (rest.len - 25) / 4 + 1) orelse return false;
        const end = 25 + 4 * parties;
        const bill = rest[5..end];
        const k = 4 * i;
        bill[0] = if (sites[i].damage > 0.25) 0 else work[at];
        bill[1] = stock[k + 2];
        bill[2] = stock[k];
        bill[3] = price;
        bill[4] = stock[k + 3];
        bill[5] = stock[k + 3];
        bill[6] = 0;
        // The home flag and owners have already been supplied by the host.
        bill[8] = rest[4];
        @memset(bill[9..20], 0);
        bill[11] = stock[k + 1];
        if (rest[2] != -1) {
            if (parties != 1 or bill[7] != 0) return false;
            bill[20] = renewal[index(rest[2], renewal.len) orelse return false];
        }
        if (!payment.close(bill)) return false;
        stock[k] = bill[2];
        stock[k + 1] = bill[11];
        const left = bill[1] - bill[15];
        stock[k + 2] = if (left > 1e-9 or bill[15] == 0) left else 0;
        stock[k + 3] = bill[4];
        rest = rest[end..];
    }
    return true;
}

test "housing and shipyards use the same store and cannot spend a public grant twice" {
    var rows: [58]f64 = @splat(0);
    var stock = [_]f64{ 1, 7, 7, 0 };
    var s = std.mem.zeroes(Site);
    s.held = 20;
    s.civil = 1;
    rows[2] = -1;
    rows[3] = 1;
    rows[12] = 1;
    rows[25] = 40;
    rows[27] = 1;
    rows[29 + 1] = 1;
    rows[29 + 3] = 1;
    rows[29 + 27] = 1;
    try std.testing.expect(charge(&rows, &stock, &.{s}, &.{ 5, 8 }, &.{8}, 1));
    try std.testing.expectEqual(1, rows[28]);
    try std.testing.expectEqual(2, rows[29 + 28]);
    try std.testing.expectEqualSlices(f64, &.{ 11, 9, 0, 0 }, &stock);
    try std.testing.expect(!charge(rows[0..28], &stock, &.{s}, &.{5}, &.{8}, 1));
}
