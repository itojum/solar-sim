const std = @import("std");
fn number(x: f64, max: usize) ?usize {
    if (!(x >= 0 and x <= @as(f64, @floatFromInt(max)) and x == @floor(x))) return null;
    return @intFromFloat(x);
}
fn take(comptime T: type, rest: *[]f64, n: usize) ?[]T {
    const stride = @sizeOf(T) / 8;
    if (n > rest.len / stride) return null;
    const data: []T = @ptrCast(rest.*[0 .. n * stride]);
    rest.* = rest.*[n * stride ..];
    return data;
}
const Buyer = extern struct { country: f64, blocked: f64, branches: f64, cash: f64, capital: f64, debt: f64, invested: f64, purchases: f64 };
const Target = extern struct { index: f64, locked: f64, offices: f64, exceptions: f64, distributed: f64, buyer: f64, price: f64, paid: f64 };
const Office = extern struct { blocked: f64, losses: f64, working: f64, equipment: f64, cost: f64, due: f64, value: f64, profit: f64, units: f64 };
fn budget(cash: f64, capital: f64, debt: f64) f64 {
    return @max(0, cash - capital * 0.25 - debt);
}

// Return after the first agreement. Its buyer can itself be considered
// later in this review, now including the acquired operation and losses.
pub fn succession(data: []f64) bool {
    if (data.len < 1) return false;
    const n = number(data[0], data.len) orelse return false;
    if (n == 0) return false;
    var rest = data[1..];
    const buyers = take(Buyer, &rest, n) orelse return false;
    data[0] = -1;
    while (rest.len > 0) {
        const t = &(take(Target, &rest, 1) orelse return false)[0];
        const i = number(t.index, n - 1) orelse return false;
        const seller = buyers[i];
        const branches = take(Office, &rest, number(t.offices, rest.len) orelse return false) orelse return false;
        const excluded = take(f64, &rest, number(t.exceptions, rest.len) orelse return false) orelse return false;
        if (t.locked != 0 or seller.debt != 0 or branches.len == 0) continue;
        var price: f64 = 0;
        var profit: f64 = 0;
        var impaired = false;
        var blocked = false;
        for (branches) |b| {
            if (b.blocked != 0) blocked = true;
            if (b.losses >= 6) impaired = true;
            price += b.working + b.equipment + @max(0, b.cost * 0.5 + b.due) + b.value;
            profit += b.profit * b.units / 10;
        }
        if (blocked or !impaired or !(price > 0 and profit * 120 > price)) continue;
        for (buyers, 0..) |*buyer, j| {
            if (i == j or buyer.country != seller.country or buyer.blocked != 0 or buyer.branches == 0) continue;
            if (price > budget(buyer.cash, buyer.capital, buyer.debt)) continue;
            const limit = 3 + @floor(2 * @log2(1 + @max(0, buyer.invested + buyer.cash - buyer.debt) / @max(1e-9, buyer.capital)));
            if (buyer.branches + t.offices > limit) continue;
            const id: f64 = @floatFromInt(j);
            if (std.mem.indexOfScalar(f64, excluded, id) != null) continue;
            buyer.cash -= price;
            buyer.invested += price;
            buyer.purchases += 1;
            t.distributed = t.distributed + price + seller.cash;
            t.buyer = id;
            t.price = price;
            t.paid = price + seller.cash;
            data[0] = t.index;
            break;
        }
        if (data[0] >= 0) break;
    }
    return true;
}
fn fee(capital: f64, sales: f64, workers: f64) f64 {
    const turnover = @max(0, sales);
    const basic = @min(capital * 0.001, turnover * 0.01);
    return if (workers <= 100000) basic else basic + turnover * (0.0005 * @min(8, @log2(workers / 100000)));
}
fn offices(population: f64) f64 {
    return if (population >= 1e7) 4 else if (population >= 1e6) 3 else 2;
}
const Country = extern struct { gdp: f64, represented: f64, merged: f64 };
const Port = extern struct { country: f64, population: f64, count: f64, plots: f64, choice: f64 };
const Candidate = extern struct {
    locked: f64,
    streak: f64,
    book: f64,
    revenue: f64,
    profit: f64,
    reserves: f64,
    payroll: f64,
    free: f64,
    units: f64,
    tracked: f64,
    sales: f64,
    result: f64,
    workers: f64,
    multiple: f64,
    liquid: f64,
    operator_cash: f64,
    operator_pay: f64,
    profit_years: f64,
    sales_years: f64,
    revenues: [3]f64,
    profits: [3]f64,
};
// Same as foundingReserve in entry.ts.
const founding_reserve = 2;
fn yield(x: Candidate, minimum: f64) f64 {
    if (x.locked != 0 or x.streak < 24 or x.book <= 0 or !(x.revenue > 0) or x.units <= 2 or x.units != x.tracked or x.sales < minimum or x.profit_years < 2 or x.sales_years < 2) return 0;
    const capital = x.book * 0.3;
    if (x.free < capital or x.reserves < capital + founding_reserve * x.payroll or x.profit * 60 <= capital) return 0;
    if (x.multiple != 0 and (x.liquid < capital or x.operator_cash < capital + founding_reserve * x.operator_pay)) return 0;
    const m = number(x.sales_years, 3) orelse return 0;
    const n = number(x.profit_years, 3) orelse return 0;
    for (x.revenues[0..m]) |avg| if (avg < minimum) return 0;
    var normal = x.result;
    for (x.profits[0..n]) |amount| normal = @min(normal, amount / 12);
    const fraction = 2 / x.units;
    return (fraction * normal - fee(capital, fraction * x.sales, fraction * x.workers)) / capital;
}
pub fn entry(data: []f64) bool {
    if (data.len == 0) return false;
    const n = number(data[0], data.len) orelse return false;
    if (n == 0) return false;
    var rest = data[1..];
    const countries = take(Country, &rest, n) orelse return false;
    var market: f64 = 0;
    for (countries) |f| if (f.merged == 0) {
        market += @max(0, f.gdp);
    };
    market = market * 30 / 365.2425;
    while (rest.len > 0) {
        const p = &(take(Port, &rest, 1) orelse return false)[0];
        const country = &countries[number(p.country, n - 1) orelse return false];
        const candidates = take(Candidate, &rest, number(p.plots, rest.len) orelse return false) orelse return false;
        p.choice = -1;
        if (p.count >= offices(p.population)) continue;
        const local = country.gdp * 30 / 365.2425;
        const minimum = if (country.represented == 0 and local > 0) @min(market * 0.002, local * 0.001) else @min(market * @as(f64, if (p.count != 0) 0.006 else 0.003), if (local > 0) local * @as(f64, if (p.count != 0) 0.02 else 0.01) else std.math.inf(f64));
        var best: f64 = 1.0 / 60.0;
        for (candidates, 0..) |x, i| {
            const rate = yield(x, minimum);
            if (rate > best) {
                best = rate;
                p.choice = @floatFromInt(i);
            }
        }
        if (p.choice >= 0) country.represented = 1;
    }
    return true;
}
const Site = extern struct { population: f64, count: f64, occupied: f64 };
const Parent = extern struct { locked: f64, cash: f64, capital: f64, invested: f64, age: f64, workers: f64, sales: f64, income: f64, fees: f64, branches: f64, choice: f64, child_cash: f64, child_capital: f64 };
const Unit = extern struct { site: f64, locked: f64, cost: f64, workers: f64, sales: f64, result: f64 };
pub fn division(data: []f64) bool {
    if (data.len == 0) return false;
    const n = number(data[0], data.len) orelse return false;
    if (n == 0) return false;
    var rest = data[1..];
    const sites = take(Site, &rest, n) orelse return false;
    while (rest.len > 0) {
        const f = &(take(Parent, &rest, 1) orelse return false)[0];
        const units = take(Unit, &rest, number(f.branches, rest.len) orelse return false) orelse return false;
        f.choice = -1;
        if (f.locked != 0 or units.len < 2 or f.age < 1800 or f.workers <= 100000 or f.income <= 0 or f.fees == 0) continue;
        const free = budget(f.cash, f.capital, 0);
        var best: f64 = 0;
        var chosen: usize = 0;
        for (units, 0..) |u, i| {
            if (u.locked != 0 or u.cost <= 0 or u.cost > f.invested or u.cost / 2 > free or u.sales <= 0 or u.sales >= f.sales or u.workers <= 0 or u.workers >= f.workers) continue;
            const j = number(u.site, n - 1) orelse return false;
            const site = sites[j];
            if (site.occupied != 0 or site.count >= offices(site.population)) continue;
            const fees = fee(1.5 * u.cost, u.sales, u.workers);
            if ((u.result - fees) * 60 <= 1.5 * u.cost) continue;
            const saving = f.fees - fees - fee(f.capital, f.sales - u.sales, f.workers - u.workers);
            if (saving > best) {
                best = saving;
                chosen = j;
                f.choice = @floatFromInt(i);
                f.child_cash = u.cost / 2;
                f.child_capital = 1.5 * u.cost;
            }
        }
        if (best > 0) {
            sites[chosen].occupied = 1;
            f.cash -= f.child_cash;
            f.invested -= units[@intFromFloat(f.choice)].cost;
        }
    }
    return true;
}
test "truncated reorganization rows are rejected" {
    var rows = [_]f64{ 1, 0 };
    try std.testing.expect(!division(&rows));
    try std.testing.expect(!entry(&rows));
    try std.testing.expect(!succession(&rows));
}
