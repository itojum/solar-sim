const std = @import("std");
const rules = @import("rules.zig");

const Bank = extern struct {
    cash: f64,
    deposits: f64,
    loans: f64,
    funding: f64,
    equity: f64,
    rate: f64,
    stress: f64,
    crisis: f64,
    pool: f64,
    trend: f64,
    has_pool: f64,
    drew: f64,
};
const Claim = extern struct {
    bank: f64,
    first: f64,
    subsidy: f64,
    reserves: f64,
    stock_change: f64,
    profit: f64,
    payroll: f64,
    revenue: f64,
    cost: f64,
    turnover: f64,
    earnings: f64,
    losses: f64,
    bad: f64,
    arrears: f64,
    blocked: f64,
    missed: f64,
    ordinary: f64,
    amount: f64,
    rate: f64,

    fn crisisLimit(c: Claim, b: Bank) f64 {
        if (b.crisis == 0) return std.math.inf(f64);
        if (c.missed != 0 or c.bad != 0 or c.losses != 0 or !(c.earnings > 0)) return 0;
        return @min(c.turnover, 3 * c.earnings, 0.25 * b.equity) * (1 - b.stress);
    }
};

fn index(x: f64, n: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(n)) and @floor(x) == x)) return null;
    return @intFromFloat(x);
}

// Subsidies are already posted in the row. Keep reserve requirements and
// institutional cash current before checking each subsequent workplace.
pub fn close(data: []f64) bool {
    if (data.len == 0) return true;
    if (data.len < 2) return false;
    const width = @sizeOf(Bank) / 8;
    const n = index(data[1], 1 + (data.len - 2) / width) orelse return false;
    const start = 2 + n * width;
    if ((data.len - start) % (@sizeOf(Claim) / 8) != 0) return false;
    const banks: []Bank = @ptrCast(data[2..start]);
    const claims: []Claim = @ptrCast(data[start..]);
    for (claims, 0..) |*c, i| {
        const b = &banks[index(c.bank, n) orelse return false];
        const first = &claims[index(c.first, i + 1) orelse return false];
        c.amount = 0;
        if (first.ordinary != 0 or c.blocked != 0 or c.arrears != 0 or !(c.profit > 0) or c.revenue == 0 or c.revenue < 0.72 * c.cost) continue;
        const need = c.stock_change - c.reserves - (c.profit - c.profit * data[0]) - c.subsidy;
        if (!(need > 0)) continue;
        const claim = @min(need, c.payroll);
        const idle = if (b.has_pool != 0) @max(0, b.pool - 0.15 * b.trend) else 0;
        const room = @max(0, @min(b.cash - 0.22 * b.deposits + idle, b.equity * 7 - b.loans));
        const amount = @min(claim, 0.4 * c.revenue, room, 0.25 * b.equity, c.crisisLimit(b.*));
        if (amount < 0.5 * claim or !(amount > 0)) continue;
        const r = rules.fund(.{ .cash = b.cash, .deposits = b.deposits, .loans = b.loans, .funding = b.funding, .idle = idle, .amount = amount });
        b.cash = r[0];
        b.loans = r[1];
        if (r[3] > 0) {
            b.funding = r[2];
            b.pool -= r[3];
            b.drew = 1;
        }
        c.reserves += amount;
        c.amount = amount;
        c.rate = b.rate + 0.02;
        first.ordinary = 1;
    }
    return true;
}

test "bridge may cover exactly half, only once per borrower" {
    try std.testing.expectEqual(19, @sizeOf(Claim) / 8);
    var d: [2 + 12 + 19 * 3]f64 = @splat(0);
    d[0..14].* = .{ 0.2, 1, 2, 0, 0, 0, 100, 0.04, 0, 0, 4, 0, 1, 0 };
    const claims: []Claim = @ptrCast(d[14..]);
    for (claims) |*c| {
        c.stock_change = 12;
        c.profit = 5;
        c.payroll = 4;
        c.revenue = 20;
    }
    claims[2].first = 2;
    try std.testing.expect(close(d[0..0]));
    try std.testing.expect(!close(d[0..15]));
    try std.testing.expect(close(&d));
    try std.testing.expectEqual(4, claims[0].amount);
    try std.testing.expectEqual(0, claims[1].amount);
    try std.testing.expectEqual(2, claims[2].amount);
    try std.testing.expectEqual(6, d[4]);
    try std.testing.expectEqual(4, d[5]);
}
