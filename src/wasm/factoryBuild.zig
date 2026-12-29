const std = @import("std");
const policy = @import("industrialPolicy.zig");

// The opening ledger uses the same ranked bids as project credit (147).
// After a purchase only the cursor and the winning row cross the boundary.
const Cursor = extern struct {
    mode: f64,
    kit: f64,
    stock: f64,
    land: f64,
    slots: f64,
    unstable: f64,
    kiln: f64,
    next: f64,
    count: f64,
    paid: f64,
    progress: f64,
    done: f64,

    fn select(c: *Cursor, first: f64, mine: f64) void {
        c.next = if (c.land < c.slots) first else mine;
        if (c.next >= c.count or (c.kit == 0 and !(c.stock > 0)) or
            (c.unstable != 0 and (c.kit == 0 or c.kiln != 0))) c.next = -1;
    }
    fn settle(c: *Cursor, job: Job) void {
        c.progress = job.progress + job.work * c.paid;
        c.done = 0;
        if (c.progress >= 0.99 * job.months) {
            c.done = 1;
            c.land += job.size;
            if (job.kiln != 0) c.kiln = 1;
        }
        c.select(c.next + 1, job.mine);
    }
};
const Site = extern struct {
    abandoned: f64,
    blockade: f64,
    maintenance: f64,
    damage: f64,
    unrest: f64,
    declining: f64,
    unmanned: f64,
    colony: f64,
    force: f64,
    unemployment: f64,
    vacancy: f64,
    wage: f64,
    capital: f64,
    coverage: f64,

    fn rate(b: Site) f64 {
        return @import("construction.zig").workRate(b.force, b.unemployment, b.vacancy, b.wage, b.capital, b.coverage);
    }
};
const Job = extern struct {
    index: f64,
    work: f64,
    units: f64,
    progress: f64,
    months: f64,
    size: f64,
    kiln: f64,
    mine: f64,
};
const Land = extern struct { size: f64, kiln: f64 };

pub fn build(data: []f64) bool {
    const head = @sizeOf(Cursor) / 8;
    if (data.len < head) return false;
    const c: *Cursor = @ptrCast(data.ptr);
    if (c.mode == 1) {
        if (data.len != head + @sizeOf(Job) / 8 or !(c.next >= 0 and c.next < c.count)) return false;
        const job: *const Job = @ptrCast(&data[head]);
        c.settle(job.*);
        return true;
    }
    const start = head + @sizeOf(Site) / 8;
    if (c.mode != 0 or data.len <= start + 1 or (data.len - start - 1) % 17 != 0) return false;
    const n = (data.len - start - 1) / 17;
    const b: *const Site = @ptrCast(&data[head]);
    c.count = @floatFromInt(n);
    c.next = -1;
    if (b.abandoned != 0 or b.blockade != 0 or b.maintenance < 1 or b.damage > 0.25 or b.unrest >= 65 or b.declining != 0) return true;
    if (b.unmanned != 0 or b.colony == 0) c.unstable = 0;
    const rows = data[start..][0 .. 1 + 15 * n];
    if (!policy.projects(rows)) return false;
    const land: []const Land = @ptrCast(data[start + 1 + 15 * n ..]);
    const rate = b.rate();
    // Land usage only grows. Once the last slot is taken, the only
    // projects still eligible are extraction sites outside the district.
    var mine: f64 = -1;
    var i = n;
    while (i != 0) {
        i -= 1;
        const row = rows[1 + 15 * i ..][0..15];
        const index = row[14];
        const lot = land[@intFromFloat(index)];
        const work = @min(rate, @max(0, row[11] - row[10]));
        const job: *Job = @ptrCast(row);
        job.* = .{ .index = index, .work = work, .units = row[9] * work / row[11], .progress = row[10], .months = row[11], .size = lot.size, .kiln = lot.kiln, .mine = mine };
        if (lot.size == 0) mine = @floatFromInt(i);
    }
    c.select(0, mine);
    return true;
}

test "finishing a factory can leave only a mine eligible and consumes the founding exception" {
    var data: [27 + 3 * 17]f64 = @splat(0);
    data[1] = 10;
    data[2] = 100;
    data[4] = 1;
    data[14] = 1;
    data[25] = 1;
    for (0..3) |i| {
        const row = data[27 + 15 * i ..][0..15];
        row[0] = 1;
        row[3] = 1;
        row[4] = if (i == 1) 20 else 1;
        row[6] = std.math.nan(f64);
        row[9] = 10;
        row[11] = 1;
    }
    data[72..].* = .{ 1, 0, 1, 1, 0, 0 };
    try std.testing.expect(!build(data[0..77]));
    try std.testing.expect(build(&data));
    try std.testing.expectEqual(0, data[7]);
    try std.testing.expectEqual(1, data[27]);
    try std.testing.expectEqual(10, data[29]);
    var next: [20]f64 = undefined;
    next[0..12].* = data[0..12].*;
    next[12..].* = data[27..35].*;
    next[0] = 1;
    next[9] = 1;
    var settling = next;
    settling[5] = 1;
    try std.testing.expect(build(&next));
    try std.testing.expectEqual(2, next[7]);
    try std.testing.expectEqual(1, next[11]);
    try std.testing.expect(build(&settling));
    try std.testing.expectEqual(-1, settling[7]);
}
test "partial payments, exact completion threshold and a depleted material store" {
    var data = [_]f64{ 1, 0, 0, 0, 1, 0, 0, 0, 2, 0.5, 0, 0, 0, 1, 2, 9.4, 10, 1, 0, -1 };
    try std.testing.expect(build(&data));
    try std.testing.expectEqual(9.9, data[10]);
    try std.testing.expectEqual(1, data[11]);
    try std.testing.expectEqual(-1, data[7]);
    try std.testing.expect(!build(&data));
}
