const std = @import("std");
const ground = @import("ground.zig");
const market = @import("market.zig");

// Inputs stay in source order. Return a ranked index instead of sorting
// entire quotes or sending the host back across the boundary for pricing.
const Contract = extern struct {
    ask: f64,
    bid: f64,
    freight: f64,
    source_quality: f64,
    destination_quality: f64,
    retained: f64,
    duty: f64,
    preference: f64,
    fixed: f64,
    reprice: f64,
    balance: f64,
    used: f64,
    made: f64,
    supply: f64,
    order: f64,
    received: f64,
    manual: f64,
    days: f64,

    fn price(c: *Contract, item: f64) bool {
        const deficit = if (item < 5) @max(0, -c.balance * 30) else 0;
        if (!(@max(deficit, c.used - c.made, c.used * 0.2) > 0)) return false;
        if (!(c.supply > 0 and c.order > 0 and (c.received > 0 or c.manual > 0))) return false;
        if (!std.math.isFinite(c.days) or c.ask >= c.bid or c.ask + c.freight >= c.bid or (c.reprice == 0 and !(c.fixed > 0))) return false;
        const ratio = c.source_quality / @max(1, c.destination_quality);
        const grade = if (ratio <= 1 or item < 15 or item == 33 or item == 39) @min(1, ratio) else @min(1.5, @sqrt(ratio));
        const values = market.quote(.{
            .ask = c.ask,
            .bid = c.bid,
            .freight = c.freight,
            .grade = grade,
            .retained = c.retained,
            .duty = c.duty,
            .preference = c.preference,
            .fixed = if (c.reprice != 0) -1 else c.fixed,
        });
        // Even a zero price can become valid after another shipment
        // blends this lot. Keep it in its original priority position.
        c.ask = values[0];
        c.bid = values[1];
        c.source_quality = grade;
        c.destination_quality = values[2];
        c.retained = values[3];
        c.preference = values[4];
        return true;
    }
};

pub fn quotes(data: []f64) bool {
    const width = @sizeOf(Contract) / 8;
    if (data.len == 0 or (data.len - 1) % (5 + width) != 0) return false;
    const item = data[0];
    const n = (data.len - 1) / (5 + width);
    const order = data[1..][0..n];
    const keys = data[1 + n ..][0 .. 4 * n];
    const rows: []Contract = @ptrCast(data[1 + 5 * n ..]);
    if (ground.rank(keys, order) != n) return false;
    var count: usize = 0;
    for (order) |index| {
        if (!rows[@intFromFloat(index)].price(item)) continue;
        order[count] = index;
        count += 1;
    }
    data[0] = @floatFromInt(count);
    return true;
}

test "priority is stable; a grade rejection remains eligible for a later reprice" {
    try std.testing.expectEqual(18 * 8, @sizeOf(Contract));
    var d: [1 + 4 * 23]f64 = @splat(0);
    d[0] = 15;
    d[5..21].* = .{ 90, 1, 2, 0, 60, 2, 1, 0, 60, 2, 1, 0, 60, 1, 2, 0 };
    const rows: []Contract = @ptrCast(d[21..]);
    for (rows) |*c| {
        c.ask = 2;
        c.bid = 10;
        c.fixed = 7;
        c.source_quality = 4;
        c.destination_quality = 1;
        c.retained = 1;
        c.used = 10;
        c.supply = 10;
        c.order = 10;
        c.received = 10;
    }
    rows[1].source_quality = 0.5;
    rows[2].reprice = 1;
    rows[3].used = 0;
    try std.testing.expect(quotes(&d));
    try std.testing.expectEqual([4]f64{ 3, 1, 2, 0 }, d[0..4].*);
    try std.testing.expectEqual(0, rows[1].ask);
    try std.testing.expectEqual(6, rows[2].ask);
    try std.testing.expectEqual(7, rows[0].ask);
    try std.testing.expectEqual(1.5, rows[0].source_quality);
    try std.testing.expect(!quotes(d[0 .. d.len - 1]));
}
