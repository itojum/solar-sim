const households = @import("households.zig");
const std = @import("std");
const economy = @import("economy.zig");
const orders = @import("market-orders.zig");
const Column = [40]f64;
const Group = extern struct { delta: f64, population: f64, essential: f64, optional: f64, durable: f64, service: f64 };
pub const Inputs = extern struct {
    netback: Column,
    raw_freight: [5]f64,
    rivals: f64,
    robot_bid: f64,
    basics: f64,
    cycles: f64,
    residents: f64,
    payroll: f64,
    service: f64,
    tax: f64,
    dividends: f64,
    service_demand: f64,
    population: f64,
    durable_order: f64,
    groups: [4]Group,
    release: f64,
    other_cash: f64,
    other_civil: f64,
    other_arms: f64,
};
pub const Ticket = extern struct { firm: f64, kind: f64, bid: f64, loan: f64, other_cash: f64 };
pub const Ledger = extern struct {
    price: Column,
    freight: Column,
    trend: Column,
    savings: [4]f64,
    spent: [4]f64,
    treasury: f64,
    household: f64,
    essential: f64,
    civil: f64,
    defense: f64,
    private: f64,
    nutrients: f64,
    durables: f64,
    firms: [128]f64,
};

fn quote(anchor: f64, pressure: f64, competition: f64, base: f64) f64 {
    return std.math.clamp(anchor * pressure / competition, base * 0.1, base * 16);
}
pub fn smooth(old: f64, target: f64, urgent: bool) f64 {
    if (old <= 0) return target;
    const rising = urgent and target > old;
    const delta = (target - old) * (if (rising) @as(f64, 0.42) else 0.24);
    return old + std.math.clamp(delta, -old * 0.16, old * (if (rising) @as(f64, 0.38) else 0.2));
}

pub fn open(r: *economy.Region, l: *const Ledger) void {
    r.demand.previous = l.trend;
    for (5..40) |i| {
        r.price[i] = l.price[i];
        r.ex_freight[i] = l.price[i] - l.freight[i];
    }
}

pub fn settle(l: *Ledger, r: *const economy.Region, x: *const Inputs, split: *const orders.Split, tickets: []const Ticket) bool {
    const competition = 1 + 0.018 * @min(x.rivals, 10);
    l.household = x.basics;
    l.essential = x.basics;
    l.civil = 0;
    l.defense = 0;
    l.durables = 0;
    l.nutrients = 0;
    l.trend = r.demand.trend;
    @memcpy(l.price[0..5], r.price[0..5]);
    l.freight[0..5].* = x.raw_freight;
    var filled: Column = @splat(0);
    for (5..40) |i| {
        const sold = r.purchased[i];
        const left = r.stock[i] - sold;
        const demand = r.orders[i];
        if (demand > 0) {
            if (r.demand.replacements[i] > 0) filled[i] = sold / demand;
            const fraction: f64 = if (i >= 34 and i <= 36) 0.1 else 1;
            const public = r.price[i] * sold * ((fraction * split.public[i]) / demand);
            if (i >= 34) l.defense += public else l.civil += public;
            const units = sold * @min(1, split.retail[i] / demand);
            if (i == 32) l.durables = units;
            l.household += units * r.price[i];
            if (i == 5 or i == 27 or i == 28) l.essential += units * r.price[i];
        }
        if (i == 20 and x.cycles == 0) l.nutrients = sold * r.price[i];
        l.freight[i] = @max(0, r.freight[i]);
        l.price[i] = closingPrice(r, i, competition, x.netback[i], x.robot_bid, left);
        if (!(l.price[i] > 0) or !std.math.isFinite(l.price[i])) return false;
    }
    if (!payFirms(l, r, &filled, tickets)) return false;
    if (x.release != 0) l.treasury = @max(0, l.treasury + x.other_cash - ((l.civil + x.other_civil) + (l.defense + x.other_arms)));
    payHouseholds(l, x, r.price[32]);
    for (@as(*const [@sizeOf(Ledger) / 8]f64, @ptrCast(l))) |value| if (!std.math.isFinite(value)) return false;
    return true;
}

pub const Renewal = extern struct { factory: f64, network: f64, routine: f64 };

pub fn renewal(r: *const economy.Region, filled: *const Column) Renewal {
    var routine: f64 = 0;
    for ([_]usize{ 15, 16, 17, 22, 23, 24, 25, 27, 33 }, [_]f64{ 0.12, 0.05, 0.08, 0.14, 0.09, 0.19, 0.12, 0.06, 0.15 }) |i, weight| routine += weight * filled[i];
    var network: f64 = 0;
    for ([_]usize{ 21, 22, 24 }, [_]f64{ 1, 0.4, 0.6 }) |i, weight| network += filled[i] * r.demand.replacements[21] * r.price[21] * weight;
    return .{ .factory = 0.35 * filled[25] + 0.65 * filled[26], .network = network, .routine = routine };
}

fn payFirms(l: *Ledger, r: *const economy.Region, filled: *const Column, tickets: []const Ticket) bool {
    const bill = renewal(r, filled);
    l.private = 0;
    for (tickets) |t| {
        if (!(t.firm >= 0 and t.firm < 128 and @floor(t.firm) == t.firm and t.bid >= 0 and t.loan >= 0)) return false;
        const j: usize = @intFromFloat(t.firm);
        var cost: f64 = 0;
        if (t.kind == 0) {
            cost = t.bid * bill.factory;
        } else if (t.kind == 1) {
            cost = bill.network;
        } else if (t.kind == 2) {
            cost = t.bid * bill.routine;
        } else if (t.kind == 3) {
            cost = t.bid * filled[26] * r.price[26];
        } else return false;
        if (t.loan > cost or (t.loan > 0 and t.kind != 3)) return false;
        l.firms[j] += t.other_cash;
        l.firms[j] += t.loan - cost;
        l.private += cost;
    }
    return true;
}

fn payHouseholds(l: *Ledger, x: *const Inputs, price: f64) void {
    l.spent = @splat(0);
    if (x.residents == 0) return;
    var batch: households.Bill = .{
        .population = x.population,
        .sales = l.household + x.service,
        .essential = l.essential,
        .durables = l.durables,
        .durable_order = x.durable_order,
        .price = price,
        .tax = x.tax,
        .service = x.service,
        .service_demand = x.service_demand,
        .payroll = x.payroll,
        .dividends = x.dividends,
        .groups = undefined,
    };
    for (x.groups, 0..) |g, i| batch.groups[i] = .{ .population = g.population, .essential = g.essential, .optional = g.optional, .durable = g.durable, .service = g.service, .savings = l.savings[i] + g.delta };
    for (households.pay(batch), 0..) |r, i| {
        l.savings[i] = r.savings;
        l.spent[i] = r.spent;
    }
}

test "replace freight, ration sales at the old price and limit treasury" {
    var r = std.mem.zeroes(economy.Region);
    var l = std.mem.zeroes(Ledger);
    var x = std.mem.zeroes(Inputs);
    var split: orders.Split = .{};
    l.price = @splat(12);
    l.freight = @splat(2);
    l.treasury = 4;
    open(&r, &l);
    r.prices.base = @splat(10);
    r.prices.basis = @splat(10);
    r.prices.pressure = @splat(1);
    r.freight[5] = 3;
    r.orders[5] = 4;
    r.stock[5] = 2;
    r.purchased[5] = 2;
    split.retail[5] = 3;
    split.public[5] = 1;
    x.release = 1;
    x.residents = 1;
    x.tax = 1;
    x.population = 1;
    x.groups[0].population = 1;
    x.groups[0].essential = 36;
    l.savings[0] = 7;
    try std.testing.expect(settle(&l, &r, &x, &split, &.{}));
    try std.testing.expectEqual(@as(f64, 13), l.price[5]);
    try std.testing.expectEqual(@as(f64, 18), l.household);
    try std.testing.expectEqual(@as(f64, 6), l.civil);
    try std.testing.expectEqual(@as(f64, 0), l.treasury);
    try std.testing.expectEqual(@as(f64, 7), l.spent[0]);
    try std.testing.expectEqual(@as(f64, 0), l.savings[0]);
}

pub fn closingPrice(r: *const economy.Region, i: usize, competition: f64, netback: f64, robot_bid: f64, left: f64) f64 {
    const p = &r.prices;
    const anchor = if (r.costs.enabled[i] != 0) p.anchor[i] else 0.45 * p.base[i] + 0.55 * p.basis[i];
    var target = quote(anchor, p.pressure[i], competition, p.base[i]);
    const abroad = netback;
    if (abroad > 0 and target > abroad and r.demand.target[i] - r.exports[i] < r.demand.target[i]) {
        target = @max(quote(anchor, p.own_pressure[i], competition, p.base[i]), abroad);
    }
    // Replace, rather than compound, direct freight on carried stock.
    var price = smooth(r.ex_freight[i], target, p.shortage[i] > 0.15 or p.stock_ratio[i] < 0.15) + @max(0, r.freight[i]);
    if (i == 26 and robot_bid >= 0 and left > 0) price = @min(price, @max(r.unit_cost[i], robot_bid));
    return price;
}
