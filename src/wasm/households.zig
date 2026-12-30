const std = @import("std");
const Group = extern struct { population: f64, essential: f64, optional: f64, durable: f64, service: f64, savings: f64 };
pub const Bill = extern struct { population: f64, sales: f64, essential: f64, durables: f64, durable_order: f64, price: f64, tax: f64, service: f64, service_demand: f64, payroll: f64, dividends: f64, groups: [4]Group };
const Payment = extern struct { units: f64, spent: f64, wages: f64, support: f64, dividends: f64, savings: f64 };

pub const weights = [_]f64{ 1, 3, 0.2, 0.6 };

// Only deposits on hand can pay for this month's consumption. Transfers
// among family members redistribute wages without creating new earnings.
pub fn pay(x: Bill) [4]Payment {
    var result: [4]Payment = undefined;
    var essential: f64 = 0;
    var optional: f64 = 0;
    var assets: f64 = 0;
    for (x.groups, weights) |g, weight| {
        essential += g.essential;
        optional += g.optional;
        assets += g.population * weight;
    }
    const vital = @min(essential, x.essential);
    const discretionary = @min(optional, @max(0, x.sales - vital));
    const durables = @min(x.durables, x.durable_order);
    const regular = @max(0, optional - x.durable_order * x.price - x.service_demand);
    const recurring_paid = @max(0, discretionary - durables * x.price - x.service);
    const salaried = x.groups[0].population + x.groups[1].population;
    const dependants = x.groups[2].population + x.groups[3].population;
    for (x.groups, weights, 0..) |g, weight, i| {
        const units = if (x.durable_order > 0) durables * g.durable / x.durable_order else 0;
        const recurring = @max(0, g.optional - g.durable * x.price - g.service);
        const bill = x.tax * ((if (essential > 0) g.essential * vital / essential else 0) + (if (regular > 0) recurring * recurring_paid / regular else 0) + (if (x.service_demand > 0) g.service * x.service / x.service_demand else 0) + units * x.price);
        const opening = g.savings;
        const spent = @min(opening, bill);
        const share: f64 = if (salaried == 0) g.population / x.population else if (i == 0) (if (x.groups[1].population > 0) @as(f64, 0.62) else 1) else if (i == 1 and x.groups[1].population > 0) 0.38 else 0;
        const wages = x.payroll * share;
        const support = if (salaried == 0 or dependants == 0) 0 else if (i < 2) -wages * 0.41 else x.payroll * 0.41 * g.population / dependants;
        const dividends = if (assets > 0) x.dividends * weight * g.population / assets else 0;
        const savings = @max(0, opening - spent + (wages + support + dividends));

        result[i] = .{ .units = units, .spent = spent, .wages = wages, .support = support, .dividends = dividends, .savings = savings };
    }
    return result;
}
pub const Period = extern struct {
    bill: Bill,
    benefits: [4]f64,
    floor: f64,
    target: f64,
    aid: f64,
    unemployment: f64,
    duration: f64,
    hardship: f64,
};

fn unit(x: f64) f64 {
    return std.math.clamp(x, 0, 1);
}
pub fn poor(mean: f64, floor: f64, by_income: bool) f64 {
    if (floor <= 0) return 0;
    if (mean <= 0) return 1;
    const x = @log(floor / mean) / 0.5 + (if (by_income) @as(f64, -0.25) else 0.25);
    const t = 1 / (1 + 0.2316419 * @abs(x));
    const tail = ((((1.330274429 * t - 1.821255978) * t + 1.781477937) * t - 0.356563782) * t + 0.31938153) * t * @exp(-x * x / 2) * 0.3989422804;
    return if (x < 0) tail else 1 - tail;
}
pub fn close(x: Period) [39]f64 {
    var out: [39]f64 = @splat(0);
    const b = x.bill;
    const desired = x.floor * (1 + 0.65 * x.target);
    var incomes: [4]f64 = undefined;
    var mean: f64 = 0;
    var gaps: f64 = 0;
    for (pay(b), b.groups, 0..) |r, g, i| {
        const added = r.wages + r.support + r.dividends;
        const income = if (g.population > 0) (added + x.benefits[i]) / g.population else 0;
        incomes[i] = income;
        const share = g.population / b.population;
        mean += share * income;
        for (0..i) |j| gaps += @abs(income - incomes[j]) * share * (b.groups[j].population / b.population);
        const ratio = @max(0, income / desired);
        const power = ratio / (ratio + 0.5);
        const realized = if (g.population > 0) unit(r.spent / (g.population * x.floor * b.tax)) else 0;
        out[8 * i ..][0..8].* = .{ r.units, r.spent, r.wages, r.support, r.dividends, r.savings, realized, power };
        out[32] += share * realized;
        out[33] += share * power;
        out[34] += share * poor(income, x.floor, false);
    }
    out[35] = mean / x.floor;
    out[36] = x.aid / @max(1, b.population) / x.floor;
    out[37] = if (mean > 0) unit(gaps / mean) else 0;
    out[38] = if (x.unemployment > 0) @min(36, 1 + x.duration * @min(0.95, x.unemployment / @max(0.001, x.hardship))) else 0;
    return out;
}

test "a short deposit limits spending and family transfers conserve payroll" {
    var x = std.mem.zeroes(Period);
    x.bill.population = 4;
    x.bill.tax = 1;
    x.bill.payroll = 100;
    x.bill.dividends = 20;
    x.bill.sales = 10;
    x.bill.essential = 10;
    x.floor = 1;
    for (&x.bill.groups) |*g| g.population = 1;
    x.bill.groups[0].savings = 3;
    x.bill.groups[0].essential = 10;
    const r = close(x);
    try std.testing.expectEqual(@as(f64, 3), r[1]);
    try std.testing.expectApproxEqAbs(@as(f64, 120), r[5] + r[13] + r[21] + r[29], 1e-10);
    try std.testing.expectApproxEqAbs(@as(f64, 0), r[3] + r[11] + r[19] + r[27], 1e-10);
}

// Settle a pooled bill and distribute each group's payment to its cities.
// Inputs for another chunk carry the same opening balances and regional bill.
const City = extern struct { population: f64, payroll: f64, dividends: f64, sales: f64, members: [4]f64, deposits: [4]f64 };
pub fn district(rows: []const f64, out: []f64) usize {
    const width = @sizeOf(Period) / 8;
    const stride = @sizeOf(City) / 8;
    if (rows.len < width or (rows.len - width) % stride != 0) return 0;
    const count = (rows.len - width) / stride;
    const n = 39 + count * 24;
    if (n > out.len) return 0;
    const x: *const Period = @ptrCast(rows.ptr);
    const b = &x.bill;
    out[0..39].* = close(x.*);
    for (0..count) |s| {
        const city: *const City = @ptrCast(&rows[width + stride * s]);
        const people = city.population / b.population;
        const pay_share = if (b.payroll != 0) @max(0, city.payroll) / b.payroll else 0;
        const equity = if (b.dividends != 0) city.dividends / b.dividends else 0;
        const purchases = if (b.sales != 0) city.sales / b.sales else 0;
        for (b.groups, 0..) |g, i| {
            const members = if (g.population != 0) city.members[i] / g.population else people;
            const wages = out[8 * i + 2] * pay_share;
            const support = out[8 * i + 3] * pay_share;
            const dividends = out[8 * i + 4] * equity;
            const spent = out[8 * i + 1];
            const left = if (g.savings > 0) city.deposits[i] * (1 - spent / g.savings) else city.deposits[i];
            out[39 + s * 24 + i * 6 ..][0..6].* = .{ members, wages, support, dividends, spent * purchases, left + (wages + support + dividends) };
        }
    }
    for (out[0..n]) |v| if (!std.math.isFinite(v)) return 0;
    return n;
}
