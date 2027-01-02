const std = @import("std");
pub const Lot = extern struct {
    owner: f64,
    units: f64,
    weight: f64,
    stopped: f64,
    operating: f64,
    lines: f64,
    value: f64,
    reserve: f64,
    result: f64,
    arrears: f64,
    eligible: f64,
    remitted: f64,
};
pub const empty = -3;
pub const coop = -1;
pub fn find(lots: []Lot, owner: f64) ?*Lot {
    for (lots) |*l| if (l.owner == owner) return l;
    return null;
}
pub fn capacity(lots: []Lot, installed: f64) f64 {
    var extra: f64 = 0;
    for (lots) |l| if (l.owner != empty) {
        extra += l.lines;
    };
    const scale = @max(1 + extra, installed);
    var live: f64 = 0;
    for (lots) |*l| {
        if (l.owner == empty) continue;
        l.weight = if (extra != 0) ((scale - extra) * l.units + 10 * l.lines) / scale else std.math.nan(f64);
        if (l.stopped == 0) live += if (extra != 0) l.weight else l.units;
    }
    return live / 10;
}

// Same grid as rightsPerPlot in plotRecords.ts.
pub const rights_per_plot = 1024;
pub fn whole(units: f64) f64 {
    return @floor(units * rights_per_plot) / rights_per_plot;
}
pub fn founding(units: f64) f64 {
    return units + @min(1, units / 2);
}
pub fn transfer(lots: []Lot, owner: f64, units: f64) bool {
    const seller = find(lots, coop) orelse return false;
    if (seller.operating != 0 or !(seller.units > units and units > 0 and whole(units) == units)) return false;
    const buyer = find(lots, owner) orelse find(lots, empty) orelse return false;
    seller.units -= units;
    buyer.owner = owner;
    buyer.units += units;
    return true;
}

const Funds = extern struct {
    reserves: f64,
    capacity: f64,
    payroll: f64,
    customers: f64,
    merchants: f64,
    advanced: f64,
    float: f64,
    blocked: f64,
    fn available(f: Funds) f64 {
        if (f.blocked != 0) return 0;
        return @max(0, f.reserves - @max(f.payroll, 0.45 * f.capacity) - f.customers - f.merchants - @max(f.advanced, f.float));
    }
    fn liquid(f: Funds, bridge: f64) f64 {
        return @max(0, f.reserves - f.customers - f.merchants - @max(f.advanced, f.float) - bridge);
    }
};
const Purchase = extern struct {
    spin: f64,
    units: f64,
    book: f64,
    streak: f64,
    eligible: f64,
    profit: f64,
    bridge: f64,
    item: f64,
    cash: f64,
    invested: f64,
    purchases: f64,
    cost: f64,
    installed: f64,
    active: f64,
    capital: f64,
    ok: f64,
    shop: Funds,
    staff: Funds,
};
pub fn buy(data: []f64) bool {
    const n = @sizeOf(Purchase) / 8;
    if (data.len < n or (data.len - n) % 12 != 0) return false;
    const p: *Purchase = @ptrCast(data.ptr);
    const lots: []Lot = @ptrCast(data[n..]);
    p.ok = 0;
    if (p.eligible == 0 or p.streak == 0) return true;
    const seller = find(lots, coop) orelse return true;
    const spin = p.spin != 0;
    if (spin) {
        const capital = p.book * (founding(p.units) / 10);
        if (p.streak < 12 or !(capital > 0 and p.shop.available() >= capital and p.profit * 60 > capital)) return true;
        if (lots.len > 2) {
            const available = if (std.math.isNan(seller.reserve)) @max(0, p.shop.available() - p.bridge) else @min(p.shop.liquid(p.bridge), p.staff.available());
            if (p.units > 2 or available < capital) return true;
        }
        p.cash = capital;
        p.capital = capital;
    }
    const price = (p.book * p.units) / 10;
    if (!(price > 0 and p.cash >= price) or !transfer(lots, 0, p.units)) return true;
    p.cash -= price;
    p.shop.reserves += price;
    if (p.item >= -1) seller.reserve += price;
    p.invested += price;
    p.purchases += 1;
    p.cost += price;
    if (spin) {
        p.shop.reserves -= p.capital;
        if (p.item >= -1) seller.reserve -= p.capital;
    }
    p.active = capacity(lots, p.installed);
    p.ok = 1;
    return true;
}

pub fn subscribe(data: []f64) bool {
    if (data.len != 9) return false;
    const budget = @max(0, data[0] - data[1] * 0.25 - data[2]);
    const price = data[3];
    data[8] = 0;
    if (price > 0 and price <= budget) {
        data[0] -= price;
        data[4] += price;
        data[5] += 1;
        data[6] += price;
        data[8] = 1;
    }
    return true;
}
const Loan = extern struct { cash: f64, loans: f64, balance: f64 };
const Departure = extern struct {
    proceeds: f64,
    working: f64,
    held: f64,
    cash: f64,
    received: f64,
    bridge: f64,
    shop: Funds,
    operator: Loan,
    branch: Loan,
    same: f64,
    labor: [4]f64,
    heir: [4]f64,
    blocked: f64,
    installed: f64,
    active: f64,
    stock: [7]f64,
    incoming: [7]f64,
};
// A withdrawal pays operating debt first, then secured branch debt. The
// cooperative takes over the workforce and any cargo already in flight.
pub fn leave(data: []f64) bool {
    const n = @sizeOf(Departure) / 8;
    if (data.len < n or (data.len - n) % 12 != 0) return false;
    const d: *Departure = @ptrCast(data.ptr);
    const lots: []Lot = @ptrCast(data[n..]);
    const seller = find(lots, 0);
    var cash = d.proceeds;
    if (seller) |s| {
        d.shop.reserves -= cash;
        s.reserve -= cash;
        if (!std.math.isNan(d.operator.balance)) {
            const local = if (!std.math.isNan(s.reserve) and d.blocked == 0) @min(d.operator.balance, @max(0, s.reserve - d.labor[1]), d.shop.liquid(d.bridge)) else 0;
            d.shop.reserves -= local;
            s.reserve -= local;
            const sale = @min(cash, d.operator.balance - local);
            d.operator.cash += local + sale;
            d.operator.loans -= local + sale;
            d.operator.balance -= local + sale;
            cash -= sale;
        }
    }
    cash += d.working;
    cash += d.held;
    if (!std.math.isNan(d.branch.balance)) {
        if (d.same != 0) {
            d.branch.cash = d.operator.cash;
            d.branch.loans = d.operator.loans;
        }
        const paid = @min(d.branch.balance, cash);
        d.branch.cash += paid;
        d.branch.loans -= paid;
        d.branch.balance -= paid;
        cash -= paid;
    }
    d.cash += cash;
    d.received += cash;
    if (seller) |s| {
        const buyer = find(lots, coop) orelse find(lots, empty) orelse return false;
        if (!std.math.isNan(buyer.reserve) and !std.math.isNan(s.reserve)) {
            buyer.reserve += s.reserve;
            for (0..3) |i| d.heir[i] += d.labor[i];
            if (d.labor[2] != 0) d.heir[3] = @max(d.heir[3], d.labor[3]);
        }
        buyer.units += s.units;
        buyer.owner = coop;
        s.owner = empty;
        d.active = capacity(lots, d.installed);
        d.stock[0] += d.incoming[0];
        d.stock[1] += d.incoming[1];
        if (d.incoming[2] > 0) {
            d.stock[2] += d.incoming[2];
            d.stock[3] += d.incoming[2];
            d.stock[4] += d.incoming[3];
        }
        if (d.incoming[4] > 0) {
            d.stock[2] += d.incoming[4];
            d.stock[3] += d.incoming[4];
            d.stock[4] += d.incoming[5];
            d.stock[5] += d.incoming[4];
            d.stock[6] += d.incoming[6];
        }
    }
    return true;
}
test "a spin-off keeps one unit of seed capital and leaves the cooperative in control" {
    var d: [56]f64 = @splat(0);
    d[0..6].* = .{ 1, 3, 100, 12, 1, 10 };
    d[16] = 100;
    d[32] = coop;
    d[33] = 10;
    d[44] = empty;
    try std.testing.expect(buy(&d));
    try std.testing.expectEqual(10, d[8]);
    try std.testing.expectEqual(90, d[16]);
    try std.testing.expectEqual(7, d[33]);
    try std.testing.expectEqual(3, d[45]);
}
test "branch and operator debts paid in sequence at a common bank" {
    var d: [70]f64 = @splat(0);
    const x: *Departure = @ptrCast(&d);
    x.proceeds = 4;
    x.working = 1;
    x.held = 1;
    x.operator = .{ .cash = 8, .loans = 8, .balance = 2 };
    x.branch.balance = 6;
    x.same = 1;
    x.blocked = 1;
    d[46] = 0;
    d[47] = 3;
    d[58] = coop;
    d[59] = 7;
    try std.testing.expect(leave(&d));
    try std.testing.expectEqual(14, x.branch.cash);
    try std.testing.expectEqual(2, x.branch.balance);
    try std.testing.expectEqual(10, d[59]);
}
