const std = @import("std");

const Cycle = extern struct {
    real: f64,
    level: f64,
    peak: f64,
    recessions: f64,
    collapses: f64,
    months: f64,
    periods: f64,
    event: f64,
    flows: [12]f64,
    averages: [60]f64,
};

fn append(comptime n: usize, buf: *[n]f64, length: *f64, value: f64) void {
    if (length.* == n) {
        std.mem.copyForwards(f64, buf[0 .. n - 1], buf[1..]);
        buf[n - 1] = value;
    } else {
        buf[@intFromFloat(length.*)] = value;
        length.* += 1;
    }
}
fn valid(x: f64, max: usize) bool {
    return x >= 0 and x <= @as(f64, @floatFromInt(max)) and @floor(x) == x;
}
pub fn cycles(data: []f64) bool {
    if (data.len % (@sizeOf(Cycle) / 8) != 0) return false;
    const rows: []Cycle = @ptrCast(data);
    for (rows) |*c| {
        if (!valid(c.months, 12) or !valid(c.periods, 60)) return false;
        c.event = 0;
        append(12, &c.flows, &c.months, c.real);
        if (c.months < 12) continue;
        var total: f64 = 0;
        for (c.flows) |v| total += v;
        const mean = total / 12;
        var peak = mean;
        for (c.averages[0..@intFromFloat(c.periods)]) |v| peak = @max(peak, v);
        append(60, &c.averages, &c.periods, mean);
        if (c.level != 0 and mean >= c.peak) {
            c.level = 0;
            c.peak = 0;
            c.event = 3;
        } else if (peak > 0) {
            if (mean <= peak * 0.7 and c.level != 2) {
                c.level = 2;
                c.peak = @max(c.peak, peak);
                c.collapses += 1;
                c.event = 2;
            } else if (mean <= peak * 0.9 and c.level == 0) {
                c.level = 1;
                c.peak = @max(c.peak, peak);
                c.recessions += 1;
                c.event = 1;
            }
        }
    }
    return true;
}

// Each directed account is aged once. The aid study has a separate book.
pub fn trade(data: []f64) bool {
    if (data.len < 2 or !valid(data[1], data.len - 2)) return false;
    const n: usize = @intFromFloat(data[1]);
    const accounts = data[2..][0..n];
    for (accounts) |*amount| {
        amount.* *= 1 - 30 / data[0];
        if (amount.* < 1e-6) amount.* = 0;
    }
    const sales = data[2 + n ..];
    if (sales.len % 3 != 0) return false;
    var i: usize = 0;
    while (i < sales.len) : (i += 3) {
        if (n == 0 or !valid(sales[i], n - 1) or !valid(sales[i + 1], n - 1)) return false;
        const value = sales[i + 2];
        if (!(value > 0)) continue;
        accounts[@intFromFloat(sales[i])] += value;
        accounts[@intFromFloat(sales[i + 1])] += value;
    }
    return true;
}

const Audit = extern struct {
    procurement: f64,
    research: f64,
    payouts: f64,
    settlement: f64,
    household: f64,
    consumption: f64,
    income_tax: f64,
    premiums: f64,
    payroll: f64,
    intermediate: f64,
    corporate: f64,
    customs: f64,
    social: f64,
    subsidy: f64,
    interest: f64,
    paid: f64,
    received: f64,
    investment: f64,
    inventory: f64,
    imports: f64,
    exports: f64,
    gdp: f64,
    surplus: f64,
    wear: f64,
    receivables: f64,
    payments: [36]f64,
    government: f64,
    market: f64,
    income: f64,
    expenditure: f64,
    income_gap: f64,
    expense_gap: f64,
};

pub fn audit(data: []f64) bool {
    if (data.len % (@sizeOf(Audit) / 8) != 0) return false;
    const rows: []Audit = @ptrCast(data);
    for (rows) |*a| {
        const hh = 0;
        const firm = 1;
        const gov = 2;
        const cap = 3;
        const foreign = 4;
        const bank = 5;
        const m = &a.payments;
        a.government = a.procurement + a.research + a.payouts + a.settlement;
        m[hh * 6 + firm] = a.household;
        m[hh * 6 + gov] = a.consumption + a.income_tax + a.premiums;
        m[firm * 6 + hh] = a.payroll;
        m[firm * 6 + firm] = a.intermediate;
        m[firm * 6 + gov] = a.corporate + a.customs;
        m[gov * 6 + hh] = a.social;
        m[gov * 6 + firm] = a.government + a.subsidy;
        m[gov * 6 + bank] = a.interest;
        m[gov * 6 + foreign] = a.paid;
        m[foreign * 6 + gov] = a.received;
        m[cap * 6 + firm] = a.investment + a.inventory;
        m[firm * 6 + foreign] = a.imports;
        m[foreign * 6 + firm] = a.exports;
        const taxes = a.consumption + a.customs;
        a.market = a.gdp + taxes;
        a.income = a.payroll + a.surplus + a.wear + taxes;
        a.expenditure = a.household + m[cap * 6 + firm] + m[gov * 6 + firm] - a.subsidy + a.exports - a.imports + taxes + a.receivables;
        a.income_gap = a.income - a.market;
        a.expense_gap = a.expenditure - a.market;
    }
    return true;
}

test "invalid history lengths and foreign account indexes" {
    var data: [80]f64 = @splat(0);
    data[5] = 13;
    try std.testing.expect(!cycles(&data));
    var deals = [_]f64{ 365, 1, 0, 0, 1, 80 };
    try std.testing.expect(!trade(&deals));
    try std.testing.expect(!audit(&data));
}
