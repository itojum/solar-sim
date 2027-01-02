const std = @import("std");
const rights = @import("companyRights.zig");
const Lot = rights.Lot;
pub const Bank = extern struct {
    enabled: f64,
    cash: f64,
    deposits: f64,
    equity: f64,
    loans: f64,
    rate: f64,
    funding: f64,
    fund: f64,
    trend: f64,
    raised: f64,
    fn idle(b: *const Bank) f64 {
        return @max(0, b.fund - 0.15 * b.trend);
    }
    pub fn room(b: *const Bank, exposure: f64) f64 {
        if (b.enabled == 0) return 0;
        return @max(0, @min(b.cash - 0.22 * b.deposits + b.idle(), b.equity * 7 - b.loans, 0.25 * b.equity - exposure));
    }
    pub fn lend(b: *Bank, amount: f64) void {
        const gap = @min(b.idle(), @max(0, amount - @max(0, b.cash - 0.22 * b.deposits)));
        if (gap > 0) {
            b.raised = 1;
            b.fund -= gap;
            b.cash += gap;
            b.funding += gap;
        }
        b.cash -= amount;
        b.loans += amount;
    }
};
const Site = extern struct {
    country: f64,
    body: f64,
    open: f64,
    stable: f64,
    damage: f64,
    maintenance: f64,
    industry: f64,
    pit_scale: f64,
    stock: f64,
    price: f64,
    shipped: f64,
    capital: f64,
    pending: f64,
    changed: f64,
};
const Plot = extern struct {
    site: f64,
    name: f64,
    item: f64,
    streak: f64,
    book: f64,
    profit: f64,
    revenue: f64,
    arrears: f64,
    subsidy: f64,
    losses: f64,
    capacity: f64,
    expansion: f64,
    stock: f64,
    target: f64,
    price: f64,
    net: f64,
    cost: f64,
    made: f64,
    service: f64,
    orders: f64,
    served: f64,
    service_price: f64,
    wage_claim: f64,
    reserves: f64,
    installed: f64,
    active: f64,
    capital: [4]f64,
    pit: f64,
    pit_value: f64,
    first: f64,
    count: f64,
    changed: f64,
    fn add(p: *Plot, amount: f64, lines: f64, service: bool) void {
        p.capital[0] += amount * 0.3;
        p.capital[1] += amount * @as(f64, if (service) 0.2 else 0.45);
        p.capital[2] += amount * @as(f64, if (service) 0.4 else 0.1);
        p.capital[3] += amount * @as(f64, if (service) 0.1 else 0.15);
        p.expansion += lines;
    }
    fn install(p: *Plot, b: *Site, lot: *Lot, lots: []Lot, cost: f64, extension: f64, units: f64) void {
        b.stock -= units;
        b.shipped += units;
        if (!std.math.isNan(p.pit)) {
            p.add(p.pit_value, p.pit / @max(0.02, b.pit_scale), false);
            p.pit = std.math.nan(f64);
        }
        p.add(cost, extension, p.service != 0);
        b.capital += cost;
        b.pending += cost;
        b.changed = 1;
        lot.lines += extension;
        lot.value += cost;
        p.installed = 1 + p.expansion;
        p.active = rights.capacity(lots, p.installed);
        p.changed = 2;
    }
};
const Firm = extern struct {
    country: f64,
    home: f64,
    name: f64,
    core: f64,
    score: f64,
    branches: f64,
    losses: f64,
    closed: f64,
    overdue: f64,
    defaulted: f64,
    registered: f64,
    cash: f64,
    capital: f64,
    debt: f64,
    drawn: f64,
    invested: f64,
    extensions: f64,
    minorities: f64,
    income: f64,
    holder: f64,
    review: f64,
    generation: f64,
    since: f64,
    streak: f64,
    sales: f64,
    values: [6]f64,
    next: [6]f64,
    reports: [12][2]f64,
    history: [12][2]f64,
    action: f64,
    selected: f64,
    price: f64,
    borrowed: f64,
    repayment: f64,
    purchases: f64,
    fn approved(f: *const Firm) bool {
        if (!std.math.isNan(f.score)) return f.score >= 50;
        for (f.history) |s| if (s[0] <= 0 or s[1] < 1) return false;
        return true;
    }
    fn manage(f: *Firm, day: f64) void {
        if (f.review == 0) return;
        var sales: f64 = 0;
        var net: f64 = 0;
        for (f.reports) |r| {
            sales += r[0];
            net += r[1];
        }
        const trend = if (std.math.isNan(f.sales)) 0 else (sales - f.sales) / @max(sales, f.sales, 1e-9);
        f.sales = sales;
        f.streak = if (net < 0) f.streak + 1 else 0;
        const performance = @max(-1, @min(1, 4 * (net / @max(sales, @abs(net), 1e-9))));
        const growth = (trend + performance) / 2;
        const directions = [_]f64{ growth, (performance - trend) / 2, -performance, growth, performance, performance * 0.5 };
        for (&f.values, directions) |*v, d| {
            const room = if (d > 0) 100 - v.* else v.*;
            v.* = @floor((v.* + d * room * 0.04) * 100 + 0.5) / 100;
        }
        if (f.streak < 3 and day - f.since < 15 * 360) return;
        f.generation += 1;
        for (&f.values, f.next) |*v, next| v.* = @floor(70 * v.* + 30 * next + 0.5) / 100;
        f.since = day;
        f.streak = 0;
    }
};
const Ledger = struct {
    firms: []Firm,
    banks: []Bank,
    sites: []Site,
    plots: []Plot,
    lots: []Lot,
    access: []f64,
    recipe: []f64,
    exposures: []f64,
    extension: f64,
    quarter: f64,
    fn allowed(d: Ledger, from: usize, b: *const Site) bool {
        return b.open != 0 and d.access[from * d.banks.len + idx(b.country)] != 0;
    }
    fn inputs(d: Ledger, core: f64, other: f64) bool {
        return core >= 0 and other >= 0 and d.recipe[idx(core) * 40 + idx(other)] != 0;
    }
    fn ownership(d: Ledger, p: *const Plot) []Lot {
        return d.lots[idx(p.first)..][0..idx(p.count)];
    }
    fn room(d: Ledger, i: usize, bank: usize) f64 {
        return d.banks[bank].room(d.exposures[i * d.banks.len + bank]);
    }
};
fn idx(v: f64) usize {
    return @intFromFloat(v);
}
fn num(i: usize) f64 {
    return @floatFromInt(i);
}
fn valid(v: f64, n: usize) bool {
    return v >= 0 and @floor(v) == v and v < num(n);
}
fn take(comptime T: type, rest: *[]f64, count: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!valid(count, rest.len / width + 1)) return null;
    const end = width * idx(count);
    const rows: []T = @ptrCast(rest.*[0..end]);
    rest.* = rest.*[end..];
    return rows;
}
const Bid = struct {
    kind: u8 = 0,
    index: usize = 0,
    cost: f64 = 0,
    borrow: f64 = 0,
    units: f64 = 0,
    rate: f64 = 0,
};
// Re-evaluate the currently exposed inventory and operating share. Earlier
// winners have already consumed building materials and local credit.
fn steady(p: *const Plot, b: *const Site, l: *const Lot) bool {
    const arrears = if (std.math.isNan(l.arrears)) p.arrears else l.arrears;
    return l.eligible != 0 and l.operating == 0 and l.stopped == 0 and l.result > 0 and arrears == 0 and p.subsidy == 0 and b.damage <= 0.1 and b.maintenance >= 1;
}
fn extensionBid(p: *const Plot, b: *const Site, l: *const Lot, extension: f64, horizon: f64) ?Bid {
    if (!steady(p, b, l)) return null;
    const share = if (p.active == 0) 0 else (if (std.math.isNan(l.weight)) l.units else l.weight) / (10 * p.active);
    var gain = extension * l.result / (share * (1 + p.expansion));
    var units: f64 = 0;
    var cost: f64 = 0;
    if (p.service != 0) {
        gain = @min(gain, @max(0, p.orders - p.served) * p.service_price);
        cost = p.capacity * (0.1875 + 0.125 * p.expansion);
        units = cost / b.price;
    } else if (p.item >= 5) {
        const stock = if (p.item == 33) b.stock else p.stock;
        if (b.stable == 0 or p.profit <= 0 or p.arrears != 0 or p.wage_claim != 0 or p.made <= 0 or p.target <= stock) return null;
        const margin = @max(p.price, p.net) - p.cost;
        if (!(margin > 0)) return null;
        units = b.industry * 0.019;
        cost = units * b.price + p.capacity * (0.1 + 0.15 * p.expansion);
        const sales = @min(p.target - stock, 0.05 * p.made / (1 + p.expansion));
        if (120 * sales * margin < cost) return null;
    }
    if (!(cost > 0 and units > 0 and gain * horizon >= cost and b.stock >= units)) return null;
    return .{ .cost = cost, .units = units, .rate = gain };
}

fn invest(d: Ledger, i: usize) bool {
    const f = &d.firms[i];
    if (!f.approved()) return true;
    const country = idx(f.country);
    const home = &d.sites[idx(f.home)];
    const free = f.closed == 0 and f.overdue == 0 and f.defaulted == 0 and f.branches > 0 and f.losses == 0;
    const budget = if (free) @max(0, f.cash - f.capital * 0.25 - f.debt) else 0;
    const horizon = 96 + 0.48 * f.values[3];
    const caution = f.values[2];
    const related_weight = 0.55 + 0.004 * f.values[1];
    const credit = if (f.closed != 0 or f.debt != 0 or f.defaulted != 0 or f.losses != 0) 0 else @max(0, @min(d.room(i, country), f.capital * 0.5, f.income * 6));
    const limit = budget + credit * (1 - caution / 100);
    if (!(limit > 0)) return true;
    const max_branches = 3 + @floor(2 * @log2(1 + @max(0, f.invested + f.cash - f.debt) / @max(1e-9, f.capital)));
    var best = Bid{};
    // A transfer of ownership adds no capacity, so it is the last resort.
    var share = Bid{};
    for (d.plots, 0..) |*p, j| {
        const related = p.name != f.name;
        const b = &d.sites[idx(p.site)];
        if (!d.allowed(country, b)) continue;
        if (related) {
            if (!((p.item != f.core and (d.inputs(f.core, p.item) or d.inputs(p.item, f.core))) or ((p.item < 0 or f.core < 0) and p.streak >= 24))) continue;
            const stock = if (p.item == 33) b.stock else p.stock;
            if (p.arrears != 0 or p.subsidy != 0 or p.losses != 0 or !(p.profit > 0) or !(if (p.item >= 0) stock < p.target else p.revenue > 0)) continue;
        }
        const lots = d.ownership(p);
        const weight = if (related) related_weight else 1;
        if (rights.find(lots, num(i))) |l| {
            // Further plots of the same workshop, out of cash on hand.
            if (steady(p, b, l)) if (rights.find(lots, rights.coop)) |seller| if (seller.operating == 0) {
                const price = p.book * 0.1;
                const more = rights.whole(@min(l.units, seller.units - 1, budget / price));
                const rate = 0.05 * p.profit / price * (0.8 + 0.004 * f.values[0]) * @as(f64, if (b.country == f.country) 1 else 0.8) * @as(f64, if (b.body == home.body) 1 else 0.65) * weight;
                if (more > 0 and rate > share.rate and rate * horizon > 1)
                    share = .{ .kind = 4, .index = j, .units = more, .rate = rate };
            };
            var bid = extensionBid(p, b, l, d.extension, horizon) orelse continue;
            const bank = idx(b.country);
            bid.borrow = @max(0, bid.cost - budget);
            if (bid.borrow > 0 and (bid.borrow > (0.45 - 0.003 * caution) * bid.cost or f.registered == 0 or f.closed != 0 or f.overdue != 0 or f.defaulted != 0 or bid.borrow > @min(d.room(i, bank), 6 * l.remitted))) continue;
            bid.rate = (bid.rate - bid.borrow * d.banks[bank].rate / 12) / bid.cost * (1.2 - 0.004 * f.values[0]) * weight;
            if (bid.rate > best.rate) {
                bid.index = j;
                bid.kind = 2;
                best = bid;
            }
        } else if (f.branches < max_branches) {
            const seller = rights.find(lots, rights.coop) orelse continue;
            if (seller.operating != 0 or seller.units <= 1) continue;
            const cost = p.book * 0.1;
            const rate = 0.05 * p.profit / cost * (0.8 + 0.004 * f.values[0]) * @as(f64, if (b.country == f.country) 1 else 0.8) * @as(f64, if (b.body == home.body) 1 else 0.65) * (1 / (1 + 0.05 * f.branches)) * weight;
            if (cost > 0 and cost <= (if (related) budget else limit) and rate > best.rate and rate * horizon > 1)
                best = .{ .kind = 1, .index = j, .cost = cost, .rate = rate, .borrow = @max(0, cost - budget) };
        }
    }
    for (d.firms, 0..) |*t, j| {
        if (i == j or t.holder != -1 or f.holder == num(j) or t.losses != 0 or !d.inputs(f.core, t.core)) continue;
        const price = t.capital * 0.1;
        const gain = t.income * 0.1 / price;
        if (price <= budget and gain > best.rate and gain * 120 > 1 and d.allowed(country, &d.sites[idx(t.home)]))
            best = .{ .kind = 3, .index = j, .cost = price, .rate = gain };
    }
    if (best.kind == 0) best = share;
    if (best.kind == 0) return true;
    if (best.kind == 3) {
        const target = &d.firms[best.index];
        if (target.closed != 0 or !(best.cost > 0)) return true;
        target.holder = num(i);
        target.cash += best.cost;
        f.cash -= best.cost;
        f.invested += best.cost;
        f.minorities += 1;
    } else {
        const p = &d.plots[best.index];
        const b = &d.sites[idx(p.site)];
        const lots = d.ownership(p);
        if (best.borrow > 0) {
            if (f.registered == 0) return true;
            const bank = &d.banks[if (best.kind == 2) idx(b.country) else country];
            bank.lend(best.borrow);
            if (best.kind == 1) {
                f.cash += best.borrow;
                f.debt = best.borrow;
                f.drawn += best.borrow;
            } else f.repayment = best.borrow / 16 + best.borrow * bank.rate * d.quarter;
        }
        if (best.kind == 1 or best.kind == 4) {
            const units: f64 = if (best.kind == 4) best.units else 1;
            const price = p.book * units / 10;
            if (f.cash < price) return true;
            if (!rights.transfer(lots, num(i), units)) return false;
            // No loan is drawn here, so the repayment column reports the plots.
            if (best.kind == 4) f.repayment = units;
            f.cash -= price;
            f.invested += price;
            f.purchases += 1;
            p.reserves += price;
            if (p.item >= -1) rights.find(lots, rights.coop).?.reserve += price;
            p.active = rights.capacity(lots, p.installed);
            p.changed = @max(1, p.changed);
            best.cost = price;
        } else {
            const lot = rights.find(lots, num(i)) orelse return false;
            f.cash -= best.cost - best.borrow;
            f.invested += best.cost - best.borrow;
            p.install(b, lot, lots, best.cost, d.extension, best.units);
            f.extensions += 1;
        }
    }
    f.action = best.kind;
    f.selected = num(best.index);
    f.price = best.cost;
    f.borrowed = best.borrow;
    return true;
}

// The ledger is shared across all bidders. Each firm can make at most one
// purchase, so a newly issued loan affects later bank room but cannot be
// counted twice in the borrower's opening exposure.
pub fn grow(data: []f64) bool {
    if (data.len < 9) return false;
    var rest = data[9..];
    const banks = take(Bank, &rest, data[3]) orelse return false;
    const sites = take(Site, &rest, data[4]) orelse return false;
    const plots = take(Plot, &rest, data[5]) orelse return false;
    const firms = take(Firm, &rest, data[6]) orelse return false;
    const lots = take(Lot, &rest, data[7]) orelse return false;
    const access = take(f64, &rest, data[3] * data[3]) orelse return false;
    const recipe = take(f64, &rest, 1600) orelse return false;
    const exposure = take(f64, &rest, data[3] * data[6]) orelse return false;
    const loans = take([3]f64, &rest, data[8]) orelse return false;
    if (rest.len != 0) return false;
    @memset(exposure, 0);
    for (loans) |loan| {
        if (!valid(loan[0], banks.len) or !valid(loan[1], firms.len)) return false;
        exposure[idx(loan[1]) * banks.len + idx(loan[0])] += loan[2];
    }
    for (sites) |b| if (!valid(b.country, banks.len)) return false;
    for (plots) |*p| {
        if (!valid(p.site, sites.len) or !valid(p.first, lots.len + 1) or !valid(p.count, lots.len + 1) or p.first + p.count > data[7] or !valid(p.item + 100, 140)) return false;
    }
    for (firms) |*f| {
        if (!valid(f.country, banks.len) or !valid(f.home, sites.len) or !valid(f.core + 1, 41)) return false;
        f.manage(data[0]);
        f.action = 0;
        f.borrowed = 0;
        f.repayment = 0;
    }
    const d = Ledger{ .banks = banks, .firms = firms, .lots = lots, .sites = sites, .plots = plots, .access = access, .recipe = recipe, .exposures = exposure, .extension = data[1], .quarter = data[2] };
    for (0..firms.len) |i| if (!invest(d, i)) return false;
    return true;
}
test "growth layout and a bank's remaining exposure after drawing from idle funds" {
    try std.testing.expectEqual(91 * 8, @sizeOf(Firm));
    try std.testing.expectEqual(35 * 8, @sizeOf(Plot));
    var b = std.mem.zeroes(Bank);
    b.enabled = 1;
    b.cash = 22;
    b.deposits = 100;
    b.fund = 30;
    b.trend = 100;
    b.equity = 100;
    try std.testing.expectEqual(15, b.room(0));
    b.lend(10);
    try std.testing.expectEqual(5, b.room(0));
    try std.testing.expectEqual(22, b.cash);
    try std.testing.expectEqual(10, b.funding);
}
test "two bidders for the final saleable plot cannot buy the same right" {
    var data: [9 + 10 + 14 + 35 + 2 * 91 + 2 * 12 + 1 + 1600 + 2]f64 = @splat(0);
    data[0..9].* = .{ 360, 0.05, 0.25, 1, 1, 1, 2, 2, 0 };
    const b: *Site = @ptrCast(&data[19]);
    b.open = 1;
    const p: *Plot = @ptrCast(&data[33]);
    p.profit = 20;
    p.book = 100;
    p.count = 2;
    p.item = 15;
    const f: []Firm = @ptrCast(data[68..250]);
    for (f) |*c| {
        c.holder = -1;
        c.cash = 100;
        c.capital = 100;
        c.score = 75;
        c.branches = 1;
    }
    const l: []Lot = @ptrCast(data[250..274]);
    l[0].owner = rights.coop;
    l[0].units = 2;
    l[1].owner = rights.empty;
    data[274] = 1;
    try std.testing.expect(grow(&data));
    try std.testing.expectEqual(90, f[0].cash);
    try std.testing.expectEqual(100, f[1].cash);
    try std.testing.expectEqual(10, p.reserves);
    try std.testing.expectEqual(1, l[0].units);
    try std.testing.expect(!grow(data[0 .. data.len - 1]));
}
