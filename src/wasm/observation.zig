const std = @import("std");
// One mutable record per nation. A header and the previous 23 observations
// are followed by supplier accumulators and each period's ordered purchases.
const Header = extern struct {
    real: f64,
    cpi: f64,
    gdp: f64,
    debt: f64,
    spending: f64,
    interest: f64,
    rows: f64,
    trade: f64,
    suppliers: f64,
    previous: [5]f64,
    elapsed: [5]f64,
    padding: [2]f64,
};
const Summary = extern struct {
    debt: f64,
    service: f64,
    red: f64,
    deficit: f64,
    share: f64,
    partner: f64,
    debt_mean: f64,
    service_mean: f64,
    growth: f64,
    prices: f64,
    scores: [5]f64,
    order: [5]f64,
    alert: f64,
};
const Period = extern struct { real: f64, cpi: f64, debt: f64, service: f64 };
const width = @sizeOf(Header) / 8;

fn count(n: f64, max: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(max)) and n == @floor(n))) return null;
    return @intFromFloat(n);
}

pub fn observe(data: []f64) bool {
    comptime std.debug.assert(@sizeOf(Header) == @sizeOf(Summary));
    var rest = data;
    while (rest.len > 0) {
        if (rest.len < width) return false;
        const h = @as(*const Header, @ptrCast(rest.ptr)).*;
        const r: *Summary = @ptrCast(rest.ptr);
        @memset(rest[0..width], 0);
        r.alert = -1;
        r.partner = -1;
        rest = rest[width..];
        const n = count(h.rows, 23) orelse return false;
        if (rest.len < n * 4) return false;
        var periods: [24]Period = undefined;
        const history: []const Period = @ptrCast(rest[0 .. n * 4]);
        @memcpy(periods[0..n], history);
        rest = rest[n * 4 ..];
        r.debt = if (h.gdp > 0) h.debt / h.gdp else 0;
        r.service = if (h.spending > 0) h.interest / h.spending else 0;
        periods[n] = .{ .real = h.real, .cpi = h.cpi, .debt = r.debt, .service = r.service };

        const suppliers = count(h.suppliers, rest.len) orelse return false;
        const totals = rest[0..suppliers];
        @memset(totals, 0);
        rest = rest[suppliers..];
        if (h.trade == 12) {
            var gdp: f64 = 0;
            var amount: f64 = 0;
            var top: f64 = 0;
            var deficit: f64 = 0;
            for (0..12) |_| {
                if (rest.len < 3) return false;
                deficit -= rest[0];
                if (rest[0] < 0) r.red += 1;
                gdp += rest[1];
                const purchases = count(rest[2], (rest.len - 3) / 2) orelse return false;
                rest = rest[3..];
                for (0..purchases) |_| {
                    if (suppliers == 0 or rest.len < 2) return false;
                    const fresh = rest[0] < 0;
                    const index = if (fresh) -1 - rest[0] else rest[0];
                    const i = count(index, suppliers - 1) orelse return false;
                    var items: usize = 0;
                    if (fresh) {
                        items = count(rest[1], rest.len - 2) orelse return false;
                        rest[1] = 0;
                        for (rest[2..][0..items]) |value| rest[1] += value;
                    }
                    totals[i] += rest[1];
                    amount += rest[1];
                    if (totals[i] > top) {
                        top = totals[i];
                        r.partner = index;
                    }
                    rest = rest[2 + items ..];
                }
            }
            if (gdp > 0) r.deficit = deficit / gdp;
            if (r.red >= 9 and r.deficit > 0.03) r.scores[0] = r.deficit / 0.05;
            if (amount > 0) r.share = top / amount;
            if (r.share >= 0.7) r.scores[1] = r.share * 1.4;
        } else if (h.trade != 0) return false;
        const recent = periods[(n + 1) -| 12 .. n + 1];
        if (recent.len >= 6) {
            for (recent) |p| {
                r.debt_mean += p.debt;
                r.service_mean += p.service;
            }
            const length: f64 = @floatFromInt(recent.len);
            r.debt_mean /= length;
            r.service_mean /= length;
            if ((r.debt_mean >= 1 and r.service_mean >= 0.15) or r.service_mean >= 0.25 or r.debt_mean >= 1.5)
                r.scores[2] = @max(r.debt_mean, r.service_mean * 6);
        }
        if (n == 23) {
            var real: f64 = 0;
            var prior: f64 = 0;
            var prices: f64 = 0;
            var base: f64 = 0;
            var declines: usize = 0;
            var complete = true;
            for (recent, 0..) |p, i| {
                const old = periods[i];
                real += p.real;
                prior += old.real;
                prices += p.cpi;
                base += old.cpi;
                if (!(p.cpi > 0 and old.cpi > 0)) complete = false;
                if (p.cpi < old.cpi) declines += 1;
            }
            if (prior / 12 > 0) r.growth = (real / 12) / (prior / 12) - 1;
            if (r.growth < -0.05) r.scores[3] = -r.growth * 15;
            if (complete) r.prices = (prices / 12) / (base / 12) - 1;
            if (r.prices < -0.01 and declines >= 9) r.scores[4] = -r.prices * 35;
        }
        // Keep first-reported issues first if scores are tied.
        var order = [_]usize{ 0, 1, 2, 3, 4 };
        for (1..5) |i| {
            var j = i;
            while (j > 0 and r.scores[order[j]] > r.scores[order[j - 1]]) : (j -= 1)
                std.mem.swap(usize, &order[j], &order[j - 1]);
        }
        for (order, 0..) |key, i| {
            r.order[i] = @floatFromInt(key);
            if (n >= 11 and r.alert < 0 and r.scores[key] >= 1.3 and !(n >= 12 and h.previous[key] >= 1.3) and h.elapsed[key] >= 1080)
                r.alert = @floatFromInt(key);
        }
    }
    return true;
}

test "six monthly observations trigger debt monitoring before notifications" {
    var data: [41]f64 = @splat(0);
    data[0..7].* = .{ 100, 100, 100, 180, 10, 3, 5 };
    for (0..5) |i| data[21 + 4 * i ..][0..4].* = .{ 100, 100, 1.8, 0.3 };
    try std.testing.expect(observe(&data));
    try std.testing.expect(data[12] >= 1.79);
    try std.testing.expectEqual(-1, data[20]);
    data[6] = 24;
    try std.testing.expect(!observe(&data));
}

test "chronological purchases determine the leading supplier and fresh warning" {
    var data: [129]f64 = @splat(0);
    data[0..9].* = .{ 80, 90, 100, 0, 10, 0, 11, 12, 2 };
    data[14] = 1080;
    for (0..11) |i| data[21 + 4 * i ..][0..4].* = .{ 100, 100, 0, 0 };
    for (0..12) |i| data[67 + 5 * i ..][0..5].* = .{ -10, 100, 1, 1, 25 };
    data[125..129].* = .{ -2, 2, 10, 15 };
    try std.testing.expect(observe(&data));
    try std.testing.expectEqual(25, data[126]);
    try std.testing.expectEqual(2, data[10]);
    try std.testing.expectEqual(1, data[5]);
    try std.testing.expectEqual(0, data[20]);
}
