const std = @import("std");

// Columns use the same product indices as Plant. No allocator, pointers into
// the world, or persistent state between calls.
const Column = [40]f64;
const Prices = extern struct {
    base: Column,
    cost: Column,
    basis: Column,
    stock_ratio: Column,
    own_ratio: Column,
    shortage: Column,
    anchor: Column,
    pressure: Column,
    own_pressure: Column,
};
var prices: Prices = undefined;

export fn priceBuffer() *Prices {
    return &prices;
}

fn operatingAnchor(base: f64, cost: f64, basis: f64) f64 {
    return 0.28 * base + 0.48 * cost + 0.24 * basis;
}

fn stockPressure(ratio: f64, shortage: f64) f64 {
    return std.math.clamp(1.82 / (0.4 + ratio) + 1.5 * shortage, 0.38, 5);
}

export fn priceBatch(first: u32, end: u32) bool {
    if (first > end or end > prices.base.len) return false;
    for (first..end) |i| {
        const p = &prices;
        p.anchor[i] = operatingAnchor(p.base[i], p.cost[i], p.basis[i]);
        p.pressure[i] = stockPressure(p.stock_ratio[i], p.shortage[i]);
        p.own_pressure[i] = stockPressure(p.own_ratio[i], p.shortage[i]);
        if (!std.math.isFinite(p.anchor[i]) or !std.math.isFinite(p.pressure[i]) or
            !std.math.isFinite(p.own_pressure[i])) return false;
    }
    return true;
}

test "empty, full, invalid ranges and non-finite result" {
    prices = std.mem.zeroes(Prices);
    try std.testing.expect(priceBatch(0, 0));
    try std.testing.expect(priceBatch(0, 40));
    try std.testing.expect(!priceBatch(5, 4));
    try std.testing.expect(!priceBatch(0, 41));
    prices.cost[39] = std.math.nan(f64);
    try std.testing.expect(!priceBatch(5, 40));
}

test "price weights and both pressure limits" {
    try std.testing.expectEqual(28.0 + 48.0 + 6.0, operatingAnchor(100, 100, 25));
    try std.testing.expectEqual(5.0, stockPressure(0, 1));
    try std.testing.expectEqual(0.38, stockPressure(10, 0));
    try std.testing.expectApproxEqAbs(1.3, stockPressure(1, 0), 1e-14);
}
