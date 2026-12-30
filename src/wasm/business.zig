const std = @import("std");

// A site has one wage book. Employers post losses in settlement order,
// including separate employers that share a single customer-facing shop.
pub const Payroll = extern struct {
    payroll: f64,
    income_tax: f64,
    paid_workers: f64,
    employed: f64,
};
pub const Cash = extern struct {
    payroll: f64,
    earnings: f64,
    turnover: f64,
    reserves: f64,
    stock_change: f64,
    subsidy: f64,
    arrears: f64,
    delinquent: f64,
    customer_funds: f64,
    merchant_due: f64,
    advanced: f64,
    float: f64,
    workers: f64,
    households: f64,
    tax: f64,
    income_rate: f64,
    collected: f64,
    plan: f64,
    backpay: f64,
    dividend: f64,
    disbursed: f64,
    update: f64,
};

// Wages are already a profit expense. The cash account records only the
// shortfall or recovery. A subsidy never increases recorded turnover.
pub fn settleCash(x: *Cash, l: *Payroll, profit: f64, revenue: f64, capacity: f64) void {
    _ = settleCashDelta(x, l, profit, revenue, capacity);
}

// Payroll for a region may be shared with accounts that post later on
// the host. Only the gap or the repayment can be nonzero for one close.
pub fn settleCashDelta(x: *Cash, l: *Payroll, profit: f64, revenue: f64, capacity: f64) f64 {
    const due = x.payroll;
    x.earnings = (if (std.math.isNan(x.earnings)) profit else x.earnings) * 0.85 + profit * 0.15;
    x.turnover = (if (std.math.isNan(x.turnover)) revenue else x.turnover) * 0.85 + revenue * 0.15;
    const cash = x.reserves - x.collected + profit - @max(0, profit) * x.tax - x.stock_change + x.subsidy;
    const gap = @min(due, @max(0, -cash));
    const repayment = if (due > 0) @min(x.arrears, @max(0, cash)) else 0;
    var left = @max(0, cash - repayment);
    x.backpay = 0;
    x.update = if (due != 0 or x.arrears != 0) 1 else 0;
    if (due == 0 and x.arrears != 0) {
        if (x.households != 0) x.backpay = @max(0, @min(x.arrears, left));
        left -= x.backpay;
        x.arrears -= x.backpay;
        if (x.arrears <= 1e-9) {
            x.arrears = 0;
            x.delinquent = 0;
        }
    }
    const spare = left - x.plan - x.customer_funds - x.merchant_due - @max(x.advanced, x.float);
    x.dividend = @max(0, @min(spare - due - (x.arrears - repayment), @max(spare - capacity, @min(spare - 0.65 * capacity, 0.25 * @max(0, profit)))));
    x.reserves = left - x.dividend;
    if (due == 0) {
        if (x.arrears != 0) x.delinquent += 1;
        return 0;
    }
    x.arrears = x.arrears + gap - repayment;
    x.delinquent = if (x.arrears > due * 0.001) x.delinquent + 1 else 0;
    x.disbursed = due - gap + repayment;
    if (gap != repayment) {
        l.payroll = @max(0, l.payroll - gap + repayment);
        l.income_tax = l.payroll * x.income_rate;
        if (x.disbursed == 0) {
            const paid = if (std.math.isNan(l.paid_workers)) l.employed else l.paid_workers;
            l.paid_workers = @max(0, paid - x.workers);
        }
    }
    return repayment - gap;
}
test "one employer misses payroll and another pays arrears to the same site" {
    try std.testing.expectEqual(22 * 8, @sizeOf(Cash));
    try std.testing.expectEqual(4 * 8, @sizeOf(Payroll));
    var labor = Payroll{ .payroll = 100, .income_tax = 20, .paid_workers = std.math.nan(f64), .employed = 50 };
    var x = std.mem.zeroes(Cash);
    x.workers = 20;
    x.payroll = 40;
    x.income_rate = 0.2;
    x.tax = 0.2;
    try std.testing.expectEqual(-40, settleCashDelta(&x, &labor, -50, 0, 10));
    try std.testing.expectEqual(40, x.arrears);
    try std.testing.expectEqual(0, x.disbursed);
    try std.testing.expectEqual(30, labor.paid_workers);
    var y = std.mem.zeroes(Cash);
    y.payroll = 60;
    y.arrears = 20;
    y.income_rate = 0.2;
    y.tax = 0.2;
    try std.testing.expectEqual(20, settleCashDelta(&y, &labor, 30, 100, 10));
    try std.testing.expectEqual(80, y.disbursed);
    try std.testing.expectEqual(4, y.reserves);
    try std.testing.expectEqual(80, labor.payroll);
    try std.testing.expectEqual(16, labor.income_tax);
}
test "former employees precede dividends, including a site without households" {
    var l = std.mem.zeroes(Payroll);
    var x = std.mem.zeroes(Cash);
    x.earnings = std.math.nan(f64);
    x.turnover = std.math.nan(f64);
    x.arrears = 10;
    x.tax = 0.2;
    x.plan = 5;
    x.customer_funds = 2;
    x.advanced = 4;
    settleCash(&x, &l, 50, 100, 10);
    try std.testing.expectEqual(0, x.backpay);
    try std.testing.expectEqual(10, x.arrears);
    try std.testing.expectEqual(19, x.dividend);
    try std.testing.expectEqual(21, x.reserves);
    try std.testing.expectEqual(50, x.earnings);
    try std.testing.expectEqual(100, x.turnover);
    x.households = 1;
    settleCash(&x, &l, 0, 0, 10);
    try std.testing.expectEqual(10, x.backpay);
    try std.testing.expectEqual(0, x.delinquent);
    try std.testing.expectEqual(11, x.reserves);
}
