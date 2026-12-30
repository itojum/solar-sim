const std = @import("std");
pub const Finance = extern struct {
    gdp: f64,
    trend: f64,
    receipts: f64,
    revenue: f64,
    leverage: f64,
    service: f64,
    fragile: f64,
    stress: f64,
    room: f64,
    current: f64,
    ordinary: f64,
    review: f64,
    taxable: f64,
    unemployed: f64,
    support: f64,
    cut: f64,
    deficit: f64,
    defense: f64,
    research: f64,
    social: f64,
    works: f64,
    military: f64,
    welfare: f64,
    expansion: f64,
    caution: f64,
    science: f64,
    war: f64,
    frontier: f64,
    recipients: f64,
    pensions: f64,
    arms_fill: f64,
    works_fill: f64,
    subsidy: f64,
    outbound: f64,
    payouts: f64,
    allocation: f64,
    spent: f64,
};
fn request(share: f64) f64 {
    return 0.3 + 0.7 * @min(1, 1.25 * share);
}
fn tax(x: Finance) f64 {
    if (x.stress != 0 or x.leverage > 1.1 or x.service > 0.25) return 0.27;
    if (x.leverage > 0.86 or x.service > 0.19) return 0.225;
    if (x.unemployed > 0.12 and x.leverage < 0.65) return 0.18;
    if (x.leverage < 0.35 and x.service < 0.06) return 0.19;
    return x.ordinary;
}
// Approve the spending envelope before clearing the debt auction. An
// appropriation reserves funds but only actual research spending binds.
pub fn plan(x: Finance) [8]f64 {
    const tax_cut = x.room * x.cut;
    const borrowing = if (x.fragile != 0) 0 else x.deficit * x.trend;
    const need = tax(x);
    const forgone = @min(tax_cut, @max(0, need - x.current) * x.taxable);
    const target = @max(0, need - tax_cut / @max(1, x.taxable));
    const rate = if (x.review != 0) x.current + std.math.clamp(target - x.current, -0.01, 0.01) else x.current;
    const slowdown = std.math.clamp(1 - x.gdp / @max(1, x.trend), 0, 0.2);
    const respond = x.fragile == 0 and x.leverage < 1.05;
    const relief = if (respond) @min(0.012 * x.trend, 0.065 * slowdown * x.trend + x.support) else 0;
    const targeted = if (respond) @min(x.support, relief + x.room - tax_cut) else 0;
    const stance = 0.005 + 0.00017 * x.military + 0.00013 * x.welfare + 0.00009 * x.expansion - 0.00008 * x.caution;
    const cut = 0.036 * x.leverage + 0.065 * @max(0, x.leverage - 0.85) + 0.045 * @max(0, x.service - 0.15) + x.fragile * 0.025;
    const regular = x.receipts * 0.65 + x.revenue * 0.35 + x.room - tax_cut + forgone + borrowing;
    const envelope = @max(0.035 * x.gdp, regular + x.gdp * (stance - cut + x.war * 0.045) + relief);
    const defense = (x.defense * (0.12 + 0.0018 * x.military) + x.war * 0.45) * request(x.arms_fill);
    const research = x.research * (0.13 + 0.001 * x.science + 0.12 * x.frontier);
    const social = if (x.recipients > 0) x.social * (0.36 + 0.0016 * x.welfare) + x.unemployed * 0.65 + @min(1, x.pensions / @max(1, x.receipts)) else 0;
    const capital = x.works * (0.14 + 0.001 * x.expansion) * request(x.works_fill);
    const available = @max(0, envelope - x.subsidy - x.outbound - x.payouts);
    const limit = @min(available * research / (defense + research + capital + social), x.spent * 1.15 + x.gdp * (0.002 + x.frontier * 0.002));
    return .{ rate, relief, targeted, defense, social, capital, limit, @max(0, available - @max(x.allocation, x.spent)) };
}

// Distribute actual proceeds. Salary and procurement have separate payees.
pub fn distribute(x: []const f64, out: []f64) usize {
    if (x.len < 12 or (x.len - 12) % 3 != 0) return 0;
    const n = (x.len - 12) / 3;
    if (6 + 4 * n > out.len) return 0;
    const fill = if (x[0] > 0) x[1] / x[0] else 0;
    const directed = @min(x[0], x[2]) * fill;
    const stimulus = @min(x[0], @max(x[3], x[2])) * fill;
    const infra = x[4] + (stimulus - directed) / @max(1, x[5]) * 6;
    const unit = (x[1] - directed) / (x[6] + infra + x[7]);
    const social = unit * x[7] + directed;
    const arms = unit * x[6];
    const works = unit * infra;
    const dt = @as(f64, 30) / 365.2425;
    out[0..6].* = .{ stimulus, infra, unit, social, arms, works };
    for (0..n) |i| {
        const at = 12 + 3 * i;
        const share = dt * (x[at] / x[8]);
        const transfer = unit * x[7] * share + if (directed != 0) directed * dt * (x[at + 1] / x[9]) else 0;
        const wages = (arms + works) * share * (1 - x[10]);
        out[6 + 4 * i ..][0..4].* = .{ transfer, wages, arms * share, works * (dt * (x[at + 2] / x[11])) };
    }
    for (out[0 .. 6 + 4 * n]) |v| if (!std.math.isFinite(v)) return 0;
    return 6 + 4 * n;
}
test "a failed auction releases no stimulus and a tax review moves at most one point" {
    var x = std.mem.zeroes(Finance);
    x.review = 1;
    x.current = 0.17;
    x.stress = 1;
    x.works = 1;
    try std.testing.expectApproxEqAbs(@as(f64, 0.18), plan(x)[0], 1e-14);
    var out: [10]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 10), distribute(&.{ 30, 0, 3, 4, 1, 100, 1, 1, 10, 3, 0.3, 5, 10, 3, 5 }, &out));
    for (out[2..]) |v| try std.testing.expectEqual(@as(f64, 0), v);
}
