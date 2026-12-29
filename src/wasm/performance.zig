const std = @import("std");
const companies = @import("companies.zig");
const Site = @import("companyAccess.zig").Site;
fn size(value: f64, limit: usize) ?usize {
    if (value >= 0 and value <= @as(f64, @floatFromInt(limit)) and value == @floor(value)) return @intFromFloat(value);
    return null;
}

const Firm = extern struct {
    cash: f64,
    debt: f64,
    capital: f64,
    income: f64,
    owner: f64,
    branches: f64,
    history: [48]f64,
    dividends: f64,
    key: f64,
    largest: f64,
    score: f64,
    received: f64,
    samples: f64,
    sector: f64,
    closed: f64,
    home: Site,
};
const width = @sizeOf(Firm) / 8;
const Branch = extern struct {
    result: f64,
    sales: f64,
    arrears: f64,
    made: f64,
    target: f64,
    item: f64,
    specialty: f64,
    present: f64,
    stopped: f64,
    plant: f64,
    site: Site,
};
const Group = extern struct { count: f64, sum: [4]f64 };

// Inactive holders outside the sample are balance-only rows. Traverse the
// active firms in order: a dividend affects the cash ratio of a later owner.
pub fn close(data: []f64) bool {
    if (data.len < 2) return false;
    const n = size(data[0], (data.len - 2) / (width + 5)) orelse return false;
    const active = size(data[1], n) orelse return false;
    const firms: []Firm = @ptrCast(data[2..][0 .. n * width]);
    const groups: []Group = @ptrCast(data[2 + n * width ..][0 .. n * 5]);
    @memset(groups, std.mem.zeroes(Group));
    var rest = data[2 + n * (width + 5) ..];
    for (firms[0..active]) |*f| {
        const len = size(f.branches, rest.len / 17) orelse return false;
        const branches: []Branch = @ptrCast(rest[0 .. len * 17]);
        rest = rest[len * 17 ..];
        var totals = [_]f64{ 0, 0, 0, 0, 0, f.cash, f.debt, f.capital, f.income };
        for (branches) |b| {
            if (b.specialty == 0) continue;
            totals[4] += 1;
            if (b.present == 0 or b.stopped != 0 or b.plant == 0 or !b.site.open()) continue;
            totals[0] += b.result;
            totals[1] += b.sales;
            if (b.arrears == 0) totals[2] += 1;
            if (if (b.item < 0) b.target != 0 else b.target > 0) {
                totals[3] += @min(1, b.made / b.target);
            } else if (b.item < 0 and b.sales > 0) totals[3] += 1;
        }
        var metrics: [10]f64 = undefined;
        if (companies.sample(&totals, &metrics) != 10) return false;
        f.history[44..48].* = metrics[5..9].*;
        f.score = -1;
        if (f.owner >= 0) {
            const owner = &firms[size(f.owner, n - 1) orelse return false];
            if (owner.closed != 0) f.owner = -1 else if (f.home.open()) {
                const amount = metrics[9];
                f.cash -= amount;
                f.dividends += amount;
                owner.cash += amount;
                owner.received += amount;
            }
        }
    }
    if (rest.len != 0) return false;
    // Preserve chronological summation and peer order even when the
    // specialties are interleaved. Only complete annual samples qualify.
    for (firms[0..active]) |f| {
        if (f.samples == 11 or f.samples == 12) groups[size(f.sector, n - 1) orelse return false].count += 1;
    }
    for (1..3) |pass| {
        for (firms[0..active]) |*f| {
            if (f.samples != 11 and f.samples != 12) continue;
            const g = &groups[size(f.sector, n - 1) orelse return false];
            if (g.count < 3) continue;
            var row: [54]f64 = undefined;
            row[0] = @floatFromInt(pass);
            row[1] = g.count;
            row[2..6].* = g.sum;
            row[6..54].* = f.history;
            var out: [8]f64 = undefined;
            if (companies.rate(&row, &out) == 0) return false;
            if (pass == 1) g.sum = out[0..4].* else {
                f.key = out[4];
                f.largest = out[5];
                f.score = out[6];
            }
        }
    }
    for (firms[0..active]) |*f| std.mem.copyForwards(f64, f.history[0..44], f.history[4..48]);
    return true;
}

test "dividends accumulate, closed holders lose their stake, short histories do not qualify" {
    try std.testing.expectEqual(69, width);
    try std.testing.expectEqual(17 * 8, @sizeOf(Branch));
    var d: [2 + 4 * (width + 5)]f64 = @splat(0);
    d[0] = 4;
    d[1] = 3;
    const fs: []Firm = @ptrCast(d[2..][0 .. 4 * width]);
    for (fs) |*f| {
        f.income = 200;
        f.capital = 100;
        f.cash = 150;
        f.samples = 11;
        f.owner = 2;
    }
    fs[0].dividends = 3;
    fs[1].owner = 3;
    fs[2].owner = -2;
    fs[2].received = 7;
    fs[2].samples = 10;
    fs[3].closed = 1;
    try std.testing.expect(close(&d));
    try std.testing.expectEqual(23, fs[0].dividends);
    try std.testing.expectEqual(-1, fs[1].owner);
    try std.testing.expectEqual(27, fs[2].received);
    try std.testing.expectEqual(-1, fs[0].score);
    d[1] = 5;
    try std.testing.expect(!close(&d));
}
