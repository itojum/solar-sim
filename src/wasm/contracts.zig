const std = @import("std");
fn size(v: f64, limit: usize) ?usize {
    if (v >= 0 and v <= @as(f64, @floatFromInt(limit)) and v == @floor(v)) return @intFromFloat(v);
    return null;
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
fn award(data: []f64) bool {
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
    var x: [6 + 5 + 2 + 16 + 3 + 6 + 1]f64 = @splat(0);
    x[0..6].* = .{ 100, 100, 1, 1, 2, 2 };
    x[13..29].* = .{ 0, 0, 0, 0, 100, 5, 5, 0, 1, 0, 127, 2, 101, 2, 5, 0 };
    x[29..32].* = .{ 2, 1, 0 };
    try std.testing.expect(review(&x));
    try std.testing.expectEqual([5]f64{ 1, 1, 1, 1, 0 }, x[6..11].*);
    try std.testing.expectEqual(@as(f64, 2), x[20]);
    try std.testing.expectEqual(@as(f64, 3), x[28]);
    x[2] = 0;
    try std.testing.expect(review(&x));
    try std.testing.expectEqual(@as(f64, 1), x[20]);
    try std.testing.expectEqual([5]f64{ 1, 1, 1, 1, 0 }, x[6..11].*);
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

const Firm = extern struct { fulfilled: f64, breaches: f64, success: f64, missed: f64, awards: f64 };
// 0 retain, 1 erase silently, 2 fulfilled, 3 missed while eligible,
// 4 loss of eligibility (a breach, but no missed-delivery trust penalty).
const Term = extern struct { buyer: f64, firm: f64, permission: f64, misses: f64, until: f64, sent: f64, minimum: f64, status: f64 };
// The host binds owners, access rights, specialty and active lots to
// the seven bits of the same eligibility mask for existing and new terms.
const qualified = 127;
pub fn review(data: []f64) bool {
    if (data.len < 9) return false;
    const day = data[0];
    const annual = data[2] != 0 and @mod(day - data[1], 360) == 0;
    data[1] = day + 360;
    const m = size(data[3], (data.len - 6) / 5) orelse return false;
    const firms: []Firm = @ptrCast(data[6..][0 .. 5 * m]);
    var rest = data[6 + 5 * m ..];
    const n = size(data[4], rest.len) orelse return false;
    if (n == 0) return false;
    const busy = rest[0..n];
    @memset(busy, 0);
    rest = rest[n..];
    const count = size(data[5], rest.len / 8) orelse return false;
    const terms: []Term = @ptrCast(rest[0 .. 8 * count]);
    rest = rest[8 * count ..];
    if (rest.len < 3 + 3 * n + m or rest[0] != data[4] or rest[1] != data[3]) return false;
    const used = rest[3 + 3 * n ..][0..m];
    const queue = rest[3 + 2 * n ..][0..n];
    @memset(queue, -1);
    @memset(used, 0);
    for (terms) |*t| {
        const buyer = size(t.buyer, n - 1) orelse return false;
        if (t.firm < 0 or data[2] == 0) {
            t.status = 1;
            continue;
        }
        if (m == 0) return false;
        const k = size(t.firm, m - 1) orelse return false;
        const f = &firms[k];
        const allowed = t.permission == qualified;
        if (allowed and t.misses < 2 and day < t.until) {
            t.status = 0;
            busy[buyer] = 1;
            used[k] = 1;
        } else if (day >= t.until and t.sent >= t.minimum) {
            t.status = 2;
            f.fulfilled += 1;
            f.success += 1;
        } else {
            t.status = if (allowed) 3 else 4;
            f.breaches += 1;
            if (allowed) f.missed += 1;
        }
    }
    if (!annual or rest[2] == 0) return true;
    const p = size(rest[2], (rest.len - 3 - 3 * n - m) / 2) orelse return false;
    const tail = rest[3 + 3 * n + m + 2 * p ..];
    if (tail.len % 16 != 0) return false;
    const bids: []Bid = @ptrCast(tail);
    for (bids) |*b| {
        const buyer = size(b.buyer, n - 1) orelse return false;
        b.eligible = if (busy[buyer] == 0 and b.eligible == qualified) 1 else 0;
        b.trust = (b.trust - 50) / 50;
    }
    if (!award(rest)) return false;
    for (queue) |id| if (id >= 0) {
        const winner = bids[@intFromFloat(id)];
        firms[@intFromFloat(winner.firm)].awards += 1;
    };
    return true;
}
