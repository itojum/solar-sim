const std = @import("std");
fn size(v: f64, limit: usize) ?usize {
    if (v >= 0 and v <= @as(f64, @floatFromInt(limit)) and v == @floor(v)) return @intFromFloat(v);
    return null;
}

// 0 retain, 1 erase silently, 2 fulfilled, 3 missed while eligible,
// 4 loss of eligibility (a breach, but no missed-delivery trust penalty).
const Contract = extern struct { firm: f64, eligible: f64, misses: f64, until: f64, sent: f64, minimum: f64, status: f64 };
pub fn expire(data: []f64) bool {
    if (data.len < 2 or (data.len - 2) % 7 != 0) return false;
    const rows: []Contract = @ptrCast(data[2..]);
    for (rows) |*c| {
        const due = data[0] >= c.until;
        c.status = if (data[1] == 0 or c.firm == 0) 1 else if (c.eligible != 0 and c.misses < 2 and !due) 0 else if (due and c.sent >= c.minimum) 2 else if (c.eligible != 0 and (due or c.misses >= 2)) 3 else 4;
    }
    return true;
}

// A buyer and a company's first positive lot establish tie order. A better
// later bid replaces the price and line without moving that company.
const Bid = extern struct {
    buyer: f64,
    firm: f64,
    pair: f64,
    eligible: f64,
    income: f64,
    misses: f64,
    trips: f64,
    profit: f64,
    qty: f64,
    stock: f64,
    target: f64,
    units: f64,
    interval: f64,
    trust: f64,
    score: f64,
    minimum: f64,
};
const Group = extern struct { head: f64, tail: f64 };
const Pair = extern struct { best: f64, next: f64 };
pub fn award(data: []f64) bool {
    if (data.len < 3) return false;
    const n = size(data[0], (data.len - 3) / 3) orelse return false;
    var rest = data[3..];
    const groups: []Group = @ptrCast(rest[0 .. 2 * n]);
    const queue = rest[2 * n .. 3 * n];
    rest = rest[3 * n ..];
    const m = size(data[1], rest.len) orelse return false;
    const used = rest[0..m];
    rest = rest[m..];
    const p = size(data[2], rest.len / 2) orelse return false;
    const pairs: []Pair = @ptrCast(rest[0 .. 2 * p]);
    rest = rest[2 * p ..];
    if (n == 0 or m == 0 or p == 0 or rest.len % 16 != 0) return false;
    const rows: []Bid = @ptrCast(rest);
    @memset(groups, .{ .head = -1, .tail = -1 });
    @memset(pairs, .{ .best = -1, .next = -1 });
    @memset(queue, -1);
    var count: usize = 0;
    for (rows, 0..) |*r, k| {
        const buyer = size(r.buyer, n - 1) orelse return false;
        const firm = size(r.firm, m - 1) orelse return false;
        const pair = &pairs[size(r.pair, p - 1) orelse return false];
        if (r.eligible == 0 or used[firm] != 0 or r.income <= 0 or r.misses != 0 or r.trips < 2 or r.profit <= 0 or r.qty <= 0 or !(r.stock < r.target)) continue;
        const shortage = 1 - r.stock / r.target;
        r.score = (shortage * r.qty * r.units / @max(30, r.interval)) * (1 + 0.03 * r.trust);
        if (!(r.score > 0)) continue;
        if (pair.best < 0) {
            const group = &groups[buyer];
            if (group.head < 0) {
                queue[count] = r.buyer;
                count += 1;
                group.head = r.pair;
            } else pairs[@intFromFloat(group.tail)].next = r.pair;
            group.tail = r.pair;
        } else {
            const old = rows[@intFromFloat(pair.best)];
            if (old.buyer != r.buyer or old.firm != r.firm) return false;
            if (r.score <= old.score) continue;
        }
        pair.best = @floatFromInt(k);
    }
    for (queue[0..count]) |*entry| {
        var cursor = groups[@intFromFloat(entry.*)].head;
        var best: f64 = -1;
        var score: f64 = 0;
        while (cursor >= 0) {
            const pair = pairs[@intFromFloat(cursor)];
            const r = rows[@intFromFloat(pair.best)];
            if (used[@intFromFloat(r.firm)] == 0 and r.score > score) {
                best = pair.best;
                score = r.score;
            }
            cursor = pair.next;
        }
        entry.* = best;
        if (best >= 0) {
            const r = &rows[@intFromFloat(best)];
            used[@intFromFloat(r.firm)] = 1;
            r.minimum = r.qty * @max(1, @floor(360 / r.interval) * 0.5);
        }
    }
    return true;
}
test "a fulfilled term survives loss of eligibility; disabling the book is silent" {
    var x = [_]f64{ 100, 1, 1, 0, 0, 100, 5, 5, 0, 1, 1, 2, 101, 2, 5, 0 };
    try std.testing.expect(expire(&x));
    try std.testing.expectEqual(@as(f64, 2), x[8]);
    try std.testing.expectEqual(@as(f64, 3), x[15]);
    x[1] = 0;
    try std.testing.expect(expire(&x));
    try std.testing.expectEqual(@as(f64, 1), x[8]);
}
test "ties keep first company position while another buyer uses its runner up" {
    var x: [19 + 16 * 5]f64 = @splat(0);
    x[0..3].* = .{ 2, 2, 4 };
    for (0..5) |j| x[19 + 16 * j ..][0..16].* = .{ 0, 0, 0, 1, 1, 0, 2, 1, 4, 0, 10, 1, 90, 0, 0, 0 };
    x[19 + 11] = 0.5;
    x[35 + 1] = 1;
    x[35 + 2] = 1;
    x[67] = 1;
    x[67 + 2] = 2;
    x[83] = 1;
    x[83 + 1] = 1;
    x[83 + 2] = 3;
    try std.testing.expect(award(&x));
    try std.testing.expectEqual([2]f64{ 2, 4 }, x[7..9].*);
    try std.testing.expectEqual(@as(f64, 8), x[51 + 15]);
}
