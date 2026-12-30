const std = @import("std");

// Input is grouped by commodity, then surface and region. The first eight
// words become results. Keep the rest for detecting stock changes caused
// by an earlier flight before putting the next commodity on the market.
const Lot = extern struct {
    first: f64,
    pooled: f64,
    order: f64,
    allocation: f64,
    share: f64,
    bid: f64,
    signal: f64,
    processing: f64,
    held: f64,
    target: f64,
    inquiries: f64,
    inputs: f64,
    available: f64,
    resale: f64,
    merchant: f64,
    fresh: f64,
    arrivals: f64,
    spare: f64,
};

pub fn availableStock(i: f64, held: f64, spare: f64) f64 {
    const unrestricted = (i >= 6 and i <= 25 and i != 13) or (i >= 33 and i <= 36) or i == 1;
    return @max(0, if (unrestricted) held else spare);
}

fn freeStock(i: f64, r: Lot) f64 {
    if (r.available == 0 or !(r.held > 0)) return 0;
    const owned = @max(0, @min(r.held, r.merchant) - r.fresh);
    if (!(r.target > 0 or owned > 0 or r.resale != 0)) return 0;
    const free = @max(owned, availableStock(i, r.held, r.spare));
    const fresh = @max(r.arrivals, r.fresh);
    return if (fresh > 0) @max(0, @min(free, r.held - fresh)) else free;
}

pub fn prepare(data: []f64) bool {
    if (data.len == 0) return true;
    const width = @sizeOf(Lot) / 8;
    if ((data.len - 1) % width != 0) return false;
    const months = data[0];
    const rows: []const Lot = @ptrCast(data[1..]);
    var need: f64 = 0;
    var value: f64 = 0;
    var item: f64 = 0;
    for (rows, 0..) |r, j| {
        // Nonnegative item numbers start a new region.
        if (r.first >= 0) {
            item = r.first;
            need = 0;
            value = 0;
        } else if (j == 0) return false;
        if (item >= 5 and r.pooled != 0 and r.inputs > 0) {
            need += @max(0, @min(r.inputs, r.target - months * r.inquiries));
            value = @max(value, r.processing);
        }
        const budget = if (!std.math.isNan(r.allocation)) r.allocation else if (r.share < 1) r.share * r.order * r.bid else std.math.inf(f64);
        const free = freeStock(item, r);
        const preference = 1 - 0.01 * r.signal;
        const keep = @min(free, r.inputs);
        const checked: f64 = if (free <= r.held) 1 else 0;
        data[1 + j * width ..][0..8].* = .{ need, value, if (r.order > 0) r.order else 0, budget, free, keep, preference, checked };
    }
    return true;
}

test "pool inputs in depot order and do not sell this month's receipts" {
    const n = 3;
    var data: [1 + n * 18]f64 = @splat(0);
    data[0] = 3;
    const rows: []Lot = @ptrCast(data[1..]);
    rows[0].first = 15;
    rows[1].first = -1;
    rows[2].first = 13;
    for (rows) |*r| {
        r.pooled = 1;
        r.target = 10;
        r.inputs = 9;
        r.inquiries = 1;
        r.processing = 30;
        r.order = 7;
        r.bid = 3;
        r.share = 0.5;
        r.allocation = std.math.nan(f64);
        r.available = 1;
        r.held = 12;
        r.arrivals = 2;
        r.merchant = 9;
        r.fresh = 1;
        r.spare = 2;
    }
    rows[1].allocation = 0;
    rows[1].processing = 50;
    rows[2].target = 0;
    try std.testing.expect(prepare(&data));
    try std.testing.expectEqual([8]f64{ 7, 30, 7, 10.5, 10, 9, 1, 1 }, data[1..9].*);
    try std.testing.expectEqual([8]f64{ 14, 50, 7, 0, 10, 9, 1, 1 }, data[19..27].*);
    try std.testing.expectEqual([8]f64{ 0, 30, 7, 10.5, 8, 8, 1, 1 }, data[37..45].*);
    try std.testing.expect(!prepare(data[0 .. data.len - 1]));
}
