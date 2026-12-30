const std = @import("std");
const period = @as(f64, 30) / 365.2425;
pub const Market = extern struct { prior: f64, trend: f64, real: f64, nominal: f64, previous: f64, deflator: f64, inflation: f64, scar: f64, unemployment: f64, balance: f64, war: f64, stress: f64 };
pub fn rates(x: Market) [6]f64 {
    const leverage = x.prior / @max(1, x.trend);
    const deflator = if (x.real > 0 and x.nominal > 0) x.nominal / x.real else x.deflator;
    const inflation = if (x.previous != 0) 0.85 * x.inflation + 0.15 * std.math.clamp((deflator / x.deflator - 1) / period, -0.08, 0.12) else 0.015;
    const base = std.math.clamp(0.014 + 0.42 * inflation - 0.021 * x.unemployment, 0.004, 0.06);
    const scar = x.scar * 0.975;
    const premium = std.math.clamp(0.001 + 0.006 * (leverage * leverage) + 0.022 * @max(0, leverage - 1) + @min(0.03, 0.15 * @max(0, -x.balance / @max(1, x.trend) - 0.035)) + x.war * 0.009 + scar + 0.003 * x.stress, 0, 0.18);
    const confidence = std.math.clamp(1 - 3.5 * premium - 0.38 * @max(0, leverage - 1) - 0.04 * x.stress, 0, 1);
    return .{ deflator, inflation, base, scar, premium, confidence };
}
pub fn bids(x: []const f64, out: []f64) usize {
    if (x.len < 4 or (x.len - 4) % 3 != 0) return 0;
    const appeal = std.math.clamp(0.65 + 14 * x[0], 0.6, 1.25) * x[1];
    var total = x[3];
    var k: usize = 1;
    var j: usize = 4;
    while (j < x.len) : (j += 3) {
        const cash = x[j];
        const held = x[j + 1];
        if (!(x[j + 2] >= 0 and x[j + 2] <= 2)) return 0;
        const room = switch (@as(u32, @intFromFloat(x[j + 2]))) {
            0 => @max(0, @min(cash * 0.035, 0.25 * cash - held * 0.75)),
            1 => @max(0, @min(cash * 0.025, 0.15 * cash - held * 0.85)),
            2 => x[2] * 0.012,
            else => return 0,
        };
        out[k] = @min(@max(0, cash), room * appeal);
        total += out[k];
        k += 1;
    }
    out[0] = total;
    return k;
}
// Clear each issue once. The first nine inputs are fixed for the whole
// auction so subsequent investor batches receive the same fill ratios.
pub fn clear(x: []const f64, out: []f64) usize {
    if (x.len < 9 or (x.len - 9) % 4 != 0) return 0;
    const n = 8 + 6 * ((x.len - 9) / 4);
    if (n > out.len) return 0;
    const treasury = x[0] + x[1] * period;
    const due = x[2] * period;
    const buffer = @min(x[3] * 0.012, x[1] * 0.1);
    const maturity = x[4];
    const need = maturity + due + (x[5] + x[6]) * period - treasury;
    const requested = @max(0, need + buffer);
    const refinanced = @min(requested, maturity * x[7]);
    const borrowed = @min(requested - refinanced, x[8]);
    const issued = borrowed + refinanced;
    const rollover = if (maturity != 0) refinanced / maturity else 0;
    const fill = if (x[8] != 0) borrowed / x[8] else 0;
    var cash = treasury + borrowed - x[5] * period;
    const advance = @max(0, -cash);
    cash = @max(0, cash);
    const paid = @min(cash, due);
    cash -= paid;
    const principal_due = maturity - refinanced;
    const repaid = @min(principal_due, cash);
    cash -= repaid;
    const executed = @min(x[6], cash / period);
    const reserves = @max(0, cash - executed * period);
    const repayment = if (maturity != 0) repaid / maturity else 0;
    const coupon = if (due != 0) paid / due else 0;
    out[0..8].* = .{ refinanced, issued, @max(0, need - issued), advance, paid, executed, reserves, due - paid + (principal_due - repaid) + advance };
    for (0..(x.len - 9) / 4) |i| {
        const k = 9 + 4 * i;
        const buy = x[k] * fill;
        const roll = x[k + 1] * rollover;
        const pay = x[k + 2] * coupon;
        const redeem = x[k + 1] * repayment;
        const arrears = @max(0, x[k + 2] - pay) + @max(0, x[k + 1] - roll - redeem);
        const late = if (arrears > 1e-12 * @max(1, x[k + 3])) arrears else 0;
        const principal = x[k + 3] - x[k + 1] + buy + roll + late;
        out[8 + 6 * i ..][0..6].* = .{ buy, roll, pay, redeem, late, principal };
    }
    for (out[0..n]) |v| if (!std.math.isFinite(v)) return 0;
    return n;
}
test "no demand for debt leaves principal overdue, not paid from an invented sale" {
    var out: [14]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 14), clear(&.{ 0, 0, 0, 10, 100, 0, 0, 0, 0, 0, 100, 0, 100 }, &out));
    try std.testing.expectEqual(@as(f64, 100), out[7]);
    try std.testing.expectEqual(@as(f64, 100), out[12]);
    try std.testing.expectEqual(@as(f64, 0), out[11]);
}
