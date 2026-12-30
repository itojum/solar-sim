const std = @import("std");

// Variable-length port records. Preserve receipt order: all local sales,
// then dispatches, then each delivery and its remaining merchant share.
const Goods = extern struct { used: f64, spoiled: f64, unpaid: f64, price: f64, shipped: f64 };
const Cargo = extern struct { item: f64, loaded: f64, landed: f64, paid: f64, aboard: f64, transit: f64, value: f64, estate: f64 };
const Office = extern struct {
    sales: f64,
    cash: f64,
    opened: f64,
    active: f64,
    payroll: f64,
    owed: f64,
    reserves: f64,
    workers: f64,
    losses: f64,
    late: f64,
    posts: f64,
    receipts: f64,
    purchases: f64,
    imports: f64,
    wages: f64,
    employees: f64,
    income_rate: f64,
    tax: f64,
    cost: f64,
    profit: f64,
    freight: f64,
    can_ship: f64,
    secured: f64,
    balance: f64,
    protected: f64,
    missed: f64,
    repaid: f64,
    handling: f64,
    capacity: f64,
    demand: f64,
    price: f64,
    works: f64,
    civil: f64,
    share: f64,
    public: f64,
    construction: f64,
    cargo_count: f64,
    draws: f64,
    claims: f64,
    paid: f64,
    rent: f64,
    bank: f64,
    private: f64,
    coverage: f64,
    building: f64,
    shipping: f64,
    retained: f64,
};
const Claim = extern struct { balance: f64, collected: f64 };
fn count(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(limit)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
const header = @sizeOf(Office) / 8;
const goods_words = 40 * @sizeOf(Goods) / 8;
comptime {
    if (header != 47) @compileError("merchant office ABI");
}

pub fn settle(data: []f64) bool {
    var rest = data;
    while (rest.len != 0) {
        if (rest.len < header + goods_words) return false;
        const o: *Office = @ptrCast(&rest[0]);
        const items: *[40]Goods = @ptrCast(&rest[header]);
        rest = rest[header + goods_words ..];
        const n = count(o.cargo_count, rest.len / 8) orelse return false;
        const cargo: []Cargo = @ptrCast(rest[0 .. 8 * n]);
        rest = rest[8 * n ..];
        const m = count(o.draws, rest.len) orelse return false;
        const draws = rest[0..m];
        rest = rest[m..];
        const k = count(o.claims, rest.len / 2) orelse return false;
        const claims: []Claim = @ptrCast(rest[0 .. 2 * k]);
        rest = rest[2 * k ..];
        for (items) |g| o.sales += @max(0, g.used - g.spoiled - g.unpaid) * g.price;
        for (items) |*g| if (g.shipped != 0) {
            o.sales += g.shipped * g.price;
            g.shipped = 0;
        };
        for (cargo) |*c| {
            const i = count(c.item, 39) orelse return false;
            const g = &items[i];
            c.aboard += c.loaded;
            var sold: f64 = 0;
            var cost: f64 = 0;
            if (c.landed != 0) {
                const known = @min(c.landed, c.aboard);
                const part = if (c.aboard > 0) known / c.aboard else 0;
                const units = c.transit * part;
                const share = if (known > 0) @min(1, units / known) else 0;
                cost = c.value * part;
                sold = c.paid * (known / c.landed) * share;
                if (known < c.landed) {
                    const old = c.paid * (1 - known / c.landed);
                    g.shipped += old;
                    c.paid -= old;
                }
                if (part >= 1 - 1e-12) {
                    c.aboard = 0;
                    c.transit = 0;
                    c.value = 0;
                } else {
                    c.aboard -= known;
                    c.transit -= units;
                    c.value -= cost;
                }
                c.paid = @max(0, c.paid - sold);
            }
            if (c.estate != 0 and (sold != 0 or cost != 0)) c.estate = sold * g.price else {
                o.sales += sold * g.price;
                c.estate = -1;
            }
            if (c.paid != 0) o.sales += c.paid * g.price;
        }
        o.sales = @max(0, o.sales);
        o.cash += o.sales;
        if (o.opened != 0) o.receipts += o.sales;
        if (o.opened != 0 and o.active != 0) {
            const cash = @max(0, o.cash);
            const support = @min(o.reserves, @max(0, o.payroll + o.owed - cash));
            o.reserves -= support;
            o.paid = @min(o.payroll + o.owed, cash + support);
            o.owed = @max(0, o.payroll + o.owed - o.paid);
            o.late = if (o.owed != 0) o.late + 1 else 0;
            if (o.paid != o.payroll) {
                o.wages = @max(0, o.wages - o.payroll + o.paid);
                o.tax = o.wages * o.income_rate;
                if (o.paid == 0) o.employees = @max(0, o.employees - o.workers);
            }
            o.rent = @min(cash + support - o.paid, o.posts * 0.015);
            o.cash = o.cash + support - o.paid - o.rent;
            o.cost = o.purchases + o.imports + o.payroll + o.rent;
            o.profit = o.receipts - o.cost;
            o.losses = if (o.profit < 0) o.losses + 1 else 0;
        }
        if (o.secured != 0 and o.cash > 0) {
            o.protected = @max(0, o.protected);
            o.bank = @min(o.cash, @max(0, o.balance - o.protected));
            o.cash -= o.bank;
            o.balance -= o.bank;
            var total: f64 = 0;
            for (draws) |d| total += d;
            var excess = o.protected + total - o.balance;
            if (o.bank > 0) for (draws) |*d| {
                if (excess <= 0) break;
                const used = @min(excess, d.*);
                excess -= used;
                d.* -= used;
            };
            if (o.bank > 0 and o.missed == 0 and o.balance - o.protected <= 1e-8) o.repaid = o.bank;
            total = 0;
            if (o.balance != 0) for (draws) |d| {
                total += d;
            };
            if (o.balance - o.protected - total <= 1e-8) o.missed = 0;
        } else o.secured = 0;
        if (o.handling != 0) {
            const amount = @min(o.capacity, o.demand) * o.price;
            if (o.handling == 2) {
                o.public = @min(amount, o.share * o.works, @max(0, o.works - o.civil));
                o.civil += o.public;
            }
            o.private = @min(@max(0, o.cash), @max(0, amount - o.public));
            if (o.private > 0) {
                o.cash -= o.private;
                if (o.active != 0) {
                    o.cost += o.private;
                    o.profit -= o.private;
                }
            }
            const revenue = o.public + o.private;
            o.coverage = if (o.demand > 0) @min(1, revenue / (o.demand * o.price)) else 1;
            o.building = @min(0.15 * revenue, 0.05 * o.construction);
            o.shipping = revenue - o.building;
        }
        for (claims) |*d| {
            const cash = @min(@max(0, o.cash), d.balance);
            const own = @min(@max(0, o.reserves - o.payroll - o.owed), d.balance - cash);
            o.reserves -= own;
            o.cash -= cash;
            d.collected += cash + own;
            d.balance = @max(0, d.balance - (cash + own));
        }
        o.freight = if (o.active != 0 and o.owed == 0 and o.can_ship != 0) @max(0, @min(o.freight, o.profit, o.cash)) else 0;
        if (o.freight > 0) {
            o.cash -= o.freight;
            o.profit -= o.freight;
            o.cost += o.freight;
        }
        if (o.cash > 0 and o.active != 0 and o.owed == 0 and o.profit > 0) {
            o.retained = @min(o.cash, o.profit * 0.25, @max(0, o.payroll + o.imports - o.reserves));
            o.reserves += o.retained;
            o.cash -= o.retained;
        }
    }
    return true;
}

test "wages and senior secured debt precede foreign collection" {
    var row: [header + goods_words + 3]f64 = @splat(0);
    const b: *Office = @ptrCast(&row[0]);
    b.opened = 1;
    b.active = 1;
    b.payroll = 30;
    b.cash = 100;
    b.secured = 1;
    b.balance = 50;
    b.protected = 10;
    b.draws = 1;
    b.claims = 1;
    row[header + goods_words ..][0..3].* = .{ 40, 50, 0 };
    try std.testing.expect(settle(&row));
    try std.testing.expect(b.paid == 30 and b.bank == 40 and b.balance == 10 and b.cash == 0);
    try std.testing.expect(row[row.len - 1] == 30 and row[row.len - 2] == 20 and row[row.len - 3] == 0);
    try std.testing.expect(!settle(row[0 .. row.len - 1]));
}
