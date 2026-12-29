const std = @import("std");
const market = @import("market.zig");

// Rows are in stable depot order for one product at a time. The first
// depot supplies the region's replacement price. Aggregate inquiries before
// multiplying by cargoMonths, just as for a single projected warehouse.
const Entry = extern struct {
    first: f64,
    last: f64,
    item: f64,
    resale: f64,
    price: f64,
    replacement: f64,
    robot: f64,
    wanted: f64,
    bid: f64,
    pending: f64,
    made: f64,
    stock: f64,
    target: f64,
    used: f64,
    spoiled: f64,
    unpaid: f64,
    inquiries: f64,
};
const Pool = struct {
    store: market.Store = std.mem.zeroes(market.Store),
    pending: f64 = 0,
    ordered: f64 = 0,
    shared: bool = false,
};
// A region may straddle the 4096-word scratch buffer. Every clearing starts
// with a first row and every product resets the accumulator independently.
var pool: Pool = .{};
pub fn open(x: []const f64, out: []f64) usize {
    const width = @sizeOf(Entry) / 8;
    if (x.len <= 1 or (x.len - 1) % width != 0 or (x.len - 1) / width * 5 > out.len) return 0;
    var k: usize = 0;
    var j: usize = 1;
    while (j < x.len) : (j += width) {
        const e: *const Entry = @ptrCast(&x[j]);
        if (e.first != 0) {
            pool = .{ .shared = e.item >= 5 and e.last == 0 };
            pool.store.index = e.item;
            pool.store.price = e.price;
            pool.store.replacement = e.replacement;
            pool.store.robot = e.robot;
        }
        const s = &pool.store;
        if (e.resale != 0 or e.price != s.price) pool.shared = false;
        const amount = @max(0, if (e.resale != 0) e.wanted else if (e.target > 0) e.wanted - e.pending else 0);
        pool.ordered += amount;
        pool.pending += e.pending;
        s.held += e.stock;
        s.target += e.target;
        s.made += e.made;
        s.used += e.used;
        s.spoiled += e.spoiled;
        s.unpaid += e.unpaid;
        s.cargo += e.inquiries;
        out[k..][0..5].* = .{ amount, if (amount > 0) e.bid else 0, 0, 1, 0 };
        if (e.last != 0 and pool.shared and pool.ordered > 0) {
            s.cargo *= x[0];
            const quote = market.orders(s.*);
            out[k + 2] = 1;
            out[k + 3] = @min(1, @max(0, quote[0] - pool.pending) / pool.ordered);
            out[k + 4] = quote[2];
        }
        k += 5;
    }
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
}

// Positive orders only, grouped by depot in catalogue order. Reserve a
// proportional share of limited credit after applying the regional caps.
pub fn budget(x: []const f64, out: []f64) usize {
    if (x.len % 6 != 0 or x.len / 6 * 3 > out.len) return 0;
    var start: usize = 0;
    var total: f64 = 0;
    var k: usize = 0;
    var j: usize = 0;
    while (j < x.len) : (j += 6) {
        const amount = x[j] * x[j + 2];
        const bid = @min(x[j + 1], x[j + 3]);
        out[k..][0..3].* = .{ amount, bid, -1 };
        total += amount * bid;
        k += 3;
        if (x[j + 4] == 0) continue;
        const cash = x[j + 5];
        if (total > cash) {
            const share = cash / total;
            var r = start;
            while (r < k) : (r += 3) out[r + 2] = share * out[r] * out[r + 1];
        }
        start = k;
        total = 0;
    }
    if (start != k) return 0;
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
}

// Snapshot a shortage immediately after each auction. Pooled regions use
// three passes (stock, outstanding orders, redistribution). Normally they
// all run in one call. For oversized regions the host passes the three
// partial totals between blocks in exactly the same order.
pub fn gaps(x: []const f64, out: []f64) usize {
    var j: usize = 0;
    var k: usize = 0;
    while (j < x.len) {
        if (x.len - j < 6 or out.len - k < 3) return 0;
        const phase = x[j];
        const need = x[j + 1];
        var missing = x[j + 2];
        var uncovered = x[j + 3];
        var spare = x[j + 4];
        const count = x[j + 5];
        j += 6;
        if (!(count >= 1 and count <= 4096 and count == @floor(count))) return 0;
        const n: usize = @intFromFloat(count);
        if (x.len - j < n * 6 or out.len - k < 3 + n * 3) return 0;
        const rows = x[j..][0 .. n * 6];
        if (need > 0 and (phase == 0 or phase == 1)) {
            for (0..n) |i| missing -= rows[i * 6 + 2] + rows[i * 6 + 3];
        }
        const pooled = need > 0 and missing > 0;
        for (0..n) |i| {
            const r = rows[i * 6 ..][0..6];
            const use = @min(r[0], r[1]);
            const gap = if (pooled) missing * (@max(0, use) / need) else if (need == 0 and r[0] > 0) @max(0, use - r[2] - r[3]) else 0;
            if (!pooled and gap == 0) {
                out[k + 3 + i * 3 ..][0..3].* = .{ 0, r[4], r[5] };
                continue;
            }
            const difference = gap - r[5];
            if (pooled and (phase == 0 or phase == 2)) {
                if (difference > 0) uncovered += difference else spare -= difference;
            }
            out[k + 3 + i * 3 ..][0..3].* = .{ gap, r[4] + @max(0, difference), @max(r[5], gap) };
        }
        if ((phase == 0 or phase == 3) and uncovered > 0 and spare > 0) {
            const transfer = @min(1, uncovered / spare);
            for (0..n) |i| {
                const r = out[k + 3 + i * 3 ..][0..3];
                const moved = (r[2] - r[0]) * transfer;
                r[1] -= moved;
                r[2] -= moved;
            }
        }
        out[k..][0..3].* = .{ missing, uncovered, spare };
        j += n * 6;
        k += 3 + n * 3;
    }
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
}

test "pool across blocks while keeping resale orders independent" {
    var out: [5]f64 = undefined;
    const first = [_]f64{ 3, 1, 0, 15, 0, 10, -1, 0, 22, 10, 2, 0, 0, 100, 22, 0, 0, 0 };
    var last = [_]f64{ 3, 0, 1, 15, 0, 10, -1, 0, 0, 10, 0, 0, 200, 100, 0, 0, 0, 0 };
    try std.testing.expectEqual(@as(usize, 5), open(&first, &out));
    try std.testing.expectEqual(@as(f64, 20), out[0]);
    try std.testing.expectEqual(@as(usize, 5), open(&last, &out));
    try std.testing.expectEqual([5]f64{ 0, 0, 1, 0, 10 }, out);
    last[4] = 1;
    last[8] = 4;
    _ = open(&first, &out);
    _ = open(&last, &out);
    try std.testing.expectEqual([5]f64{ 4, 10, 0, 1, 0 }, out);
}
test "cap the regional bid before reserving a share of cash" {
    var out: [9]f64 = undefined;
    const rows = [_]f64{ 4, 8, 0.5, 5, 0, 0, 2, 5, 1, 5, 1, 10, 1, 5, 1, 5, 1, 5 };
    try std.testing.expectEqual(@as(usize, 9), budget(&rows, &out));
    try std.testing.expectEqual([9]f64{ 2, 5, 5, 2, 5, 5, 1, 5, -1 }, out);
}
test "transfer a warehouse order before adding uncovered industrial losses" {
    var out: [9]f64 = undefined;
    const rows = [_]f64{ 0, 10, 10, 0, 0, 2, 10, 100, 0, 1, 0, 0, 0, 100, 3, 0, 4, 4 };
    try std.testing.expectEqual(@as(usize, 9), gaps(&rows, &out));
    try std.testing.expectEqual([9]f64{ 6, 6, 4, 6, 6, 6, 0, 0, 0 }, out);
}
test "depot order is conserved across gap pass boundaries" {
    var out: [6]f64 = undefined;
    var row = [_]f64{ 1, 10, 10, 0, 0, 1, 10, 100, 0, 1, 0, 0 };
    const warehouse = [_]f64{ 0, 100, 3, 0, 4, 4 };
    const machine = row[6..12].*;
    for (1..4) |pass| {
        row[0] = @floatFromInt(pass);
        for ([_][6]f64{ machine, warehouse }, 0..) |depot, i| {
            row[6..12].* = depot;
            try std.testing.expectEqual(@as(usize, 6), gaps(&row, &out));
            row[2..5].* = out[0..3].*;
            if (pass == 3) try std.testing.expectEqual(if (i == 0) [3]f64{ 6, 6, 6 } else [3]f64{ 0, 0, 0 }, out[3..6].*);
        }
    }
}
