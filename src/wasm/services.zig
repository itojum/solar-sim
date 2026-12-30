const std = @import("std");
const Sector = extern struct {
    orders: f64,
    need: f64,
    price: f64,
    quality: f64,
    basic: f64,
    payroll: f64,
    staff: f64,
    output: f64,
    budget: f64,
    sales: f64,
    supplied: f64,
    bought: f64,
    received: f64,
    capacity: f64,
    served: f64,
    waiting: f64,
    incoming: f64,
    outgoing: f64,
    income: f64,
    expense: f64,
    imports: f64,
    exports: f64,
    training: f64,
};
const Site = extern struct {
    owner: f64,
    body: f64,
    online: f64,
    power: f64,
    damage: f64,
    demand: f64,
    insured: f64,
    licence: f64,
    sales: f64,
    payout: f64,
    markets: [8]Sector,
    fn link(b: *Site, i: usize) f64 {
        const net = b.markets[4];
        return if (i == 4 or net.need == 0) 1 else @min(1, net.served / net.need);
    }
    fn local(b: *Site) void {
        b.sales = 0;
        b.payout = 0;
        for (&b.markets, 0..) |*m, i| {
            m.capacity = if (m.staff < 0) 0 else m.staff * m.output * (1 - b.damage) / m.price;
            if ((i == 3 or i == 4 or i == 7) and m.budget != 0 and m.price > 0 and b.power != 0) {
                const basic = @min(m.orders, m.basic);
                const requested = m.budget / m.price;
                const share = @min(1, @max(0, m.capacity - basic) / (@max(0, m.orders - basic) + requested));
                const limit = if (i == 3) @max(0, b.licence - m.sales) / m.price else std.math.inf(f64);
                const n = @min(requested * share, limit);
                m.sales += n * m.price;
                m.bought += n * m.price;
                m.supplied += n * m.quality;
                m.received += n * m.quality;
                m.capacity = @max(0, m.capacity - n);
            }
            const insured = if (i == 0) m.need * b.insured else 0;
            m.served = @min(m.orders, m.capacity, insured + @max(0, b.demand - b.sales + b.payout) / m.price);
            m.waiting = @max(0, m.need - m.served);
            if (insured != 0) b.payout = @min(m.served, insured) * m.price;
            b.sales += m.served * m.price;
        }
    }
};
const Host = extern struct {
    id: f64,
    ask: f64,
    price: f64,
    available: f64,
    fn less(_: void, a: Host, b: Host) bool {
        return if (a.price == b.price) a.id < b.id else a.price < b.price;
    }
};
const stride = (@sizeOf(Site) + @sizeOf(Host)) / 8;
comptime {
    if (stride != 198) @compileError("wrong service ledger width");
}
fn index(x: f64, n: usize) ?usize {
    if (!(x >= 0 and @floor(x) == x and x < @as(f64, @floatFromInt(n)))) return null;
    return @intFromFloat(x);
}
fn id(x: f64) usize {
    return @intFromFloat(x);
}
fn post(s: *Sector, b: *Site, i: usize, rate: f64, n: f64, delivered: f64, foreign: bool) void {
    const m = &b.markets[i];
    const amount = delivered * m.price;
    s.capacity -= n / rate - n;
    s.outgoing += n;
    s.income += amount;
    if (foreign) {
        s.exports += amount;
        m.imports += amount;
        if (i == 3) m.training += n * s.quality;
    }
    m.incoming += delivered;
    m.served += delivered;
    m.expense += amount;
    m.waiting = @max(0, m.need - m.served);
    b.sales += amount;
}

pub fn network(data: []f64) bool {
    if (data.len < 3) return false;
    const countries = index(data[0], data.len + 1) orelse return false;
    const bodies = index(data[1], data.len + 1) orelse return false;
    const foreign = data[2] != 0;
    var rest = data[3..];
    if (countries == 0 or bodies == 0 or countries > rest.len / countries) return false;
    const access = rest[0 .. countries * countries];
    rest = rest[access.len..];
    if (bodies > rest.len / bodies) return false;
    const rates = rest[0 .. bodies * bodies];
    rest = rest[rates.len..];
    if (rest.len % stride != 0) return false;
    const n = rest.len / stride;
    const sites: []Site = @ptrCast(rest[0 .. 194 * n]);
    const hosts: []Host = @ptrCast(rest[194 * n ..]);
    for (sites) |*b| {
        _ = index(b.owner, countries) orelse return false;
        _ = index(b.body, bodies) orelse return false;
        b.local();
    }
    // Store domestic linked lists on the unused diagonal of the foreign
    // access matrix. This avoids searching every site for each household.
    for (0..countries) |i| access[i * (countries + 1)] = 0;
    for (sites, 0..) |*b, j| {
        const m = b.markets[4];
        if (b.online != 0 and m.capacity > m.orders) {
            const top = &access[id(b.owner) * (countries + 1)];
            hosts[j].id = top.*;
            top.* = @floatFromInt(j + 1);
        }
    }
    for (sites) |*b| {
        if (b.online == 0) continue;
        const m = &b.markets[4];
        const top = &access[id(b.owner) * (countries + 1)];
        while (top.* != 0 and m.orders - m.served > 1e-6) {
            const j = id(top.*) - 1;
            const provider = &sites[j];
            const s = &provider.markets[4];
            const rate = rates[id(provider.body) * bodies + id(b.body)];
            if (!(rate > 0)) return false;
            const extra = @max(0, s.capacity - s.served - s.outgoing) * rate;
            const amount = @min(extra, m.orders - m.served);
            post(s, b, 4, rate, amount, amount, false);
            if (extra <= amount) top.* = hosts[j].id;
        }
    }
    if (!foreign) return true;
    for ([_]usize{ 4, 3, 7 }) |i| {
        var count: usize = 0;
        for (sites, 0..) |*b, j| {
            const m = b.markets[i];
            const spare = m.capacity - m.served - m.outgoing;
            if (b.online == 0 or spare <= 1e-6) continue;
            const ask = @max(0.8 * m.price, m.payroll / m.capacity / 0.88);
            hosts[count] = .{ .id = @floatFromInt(j), .ask = ask, .price = ask / m.quality, .available = spare * b.link(i) };
            count += 1;
        }
        std.mem.sortUnstable(Host, hosts[0..count], {}, Host.less);
        const share: f64 = if (i == 4) 0.8 else if (i == 7) 0.55 else 0.3;
        for (sites) |*b| {
            const m = &b.markets[i];
            if (b.online == 0 or m.served >= m.orders) continue;
            var need = @min(m.orders - m.served, m.orders * share * b.link(i));
            for (hosts[0..count]) |*h| {
                if (need <= 1e-6 or h.price > m.price / m.quality) break;
                const provider = &sites[id(h.id)];
                if (h.available <= 1e-6 or provider.owner == b.owner or access[id(provider.owner) * countries + id(b.owner)] == 0) continue;
                const s = &provider.markets[i];
                const ratio = s.quality / m.quality;
                const tasks = if (ratio <= 1) ratio else @min(1.5, @sqrt(ratio));
                if (h.ask > m.price * tasks) continue;
                const rate = rates[id(provider.body) * bodies + id(b.body)];
                if (!(rate > 0)) return false;
                const delivered = @min(h.available * rate * tasks, need);
                const work = delivered / tasks;
                h.available -= work / rate;
                need -= delivered;
                post(s, b, i, rate, work, delivered, true);
            }
        }
    }
    return true;
}

const biz = @import("business.zig");
const Review = extern struct {
    orders: f64,
    price: f64,
    served: f64,
    incoming: f64,
    outgoing: f64,
    income: f64,
    clients: f64,
    sales: f64,
    budget: f64,
    bought: f64,
    supplied: f64,
    inquiries: f64,
    limit: f64,
    client_cost: f64,
    losses: f64,
    available: f64,
    count: f64,
    revenue: f64,
    cost: f64,
    capacity: f64,
    profit: f64,
    demand: f64,
    rate: f64,
    reason: f64,
    load: f64,
    cash: biz.Cash,
};
const Employer = extern struct {
    units: f64,
    weight: f64,
    staff: f64,
    premium: f64,
    losses: f64,
    stopped: f64,
    sales: f64,
    made: f64,
    payroll: f64,
    cost: f64,
    capacity: f64,
    profit: f64,
    subsidy: f64,
    cash: biz.Cash,
};
comptime {
    if (@sizeOf(Review) != 47 * 8 or @sizeOf(Employer) != 35 * 8) @compileError("service settlement width");
}
pub fn review(data: []f64) bool {
    if (data.len < 1) return false;
    const supplies = data[0];
    var rest = data[1..];
    while (rest.len != 0) {
        if (rest.len < 5) return false;
        const payroll: *biz.Payroll = @ptrCast(&rest[1]);
        const firms = index(rest[0], 9) orelse return false;
        rest = rest[5..];
        for (0..firms) |_| {
            if (rest.len < 47) return false;
            const r: *Review = @ptrCast(&rest[0]);
            rest = rest[47..];
            const n = index(r.count, rest.len / 35 + 1) orelse return false;
            const employers: []Employer = @ptrCast(rest[0 .. 35 * n]);
            rest = rest[35 * n ..];
            r.revenue = (r.served - r.incoming) * r.price + r.income + r.sales;
            const booked = r.orders * r.price + r.income + r.sales;
            r.demand = booked;
            if (r.clients != 0) {
                const room = @max(0, r.limit - r.sales);
                const unfilled = @min(room, @max(0, r.budget - r.bought));
                const expected = booked + unfilled;
                r.demand = expected + @min(expected * 0.15, r.inquiries * 0.25, room - unfilled);
            }
            r.cost = r.cash.payroll + supplies * r.revenue + r.client_cost;
            r.capacity = @max(0.00001, @max(r.cost, r.demand) * 5);
            r.profit = r.revenue - r.cost;
            const local = r.served - r.incoming + r.outgoing;
            r.load = if (r.available > 0) local / r.available else 0;
            if (n == 0) biz.settleCash(&r.cash, payroll, r.profit, r.revenue, r.capacity) else {
                var capacity: f64 = 0;
                var base = r.cash.payroll;
                for (employers) |e| {
                    capacity += e.staff * (e.weight / e.units);
                    base -= e.premium;
                }
                base = @max(0, base);
                r.cash.earnings = (if (std.math.isNan(r.cash.earnings)) r.profit else r.cash.earnings) * 0.85 + r.profit * 0.15;
                r.cash.turnover = (if (std.math.isNan(r.cash.turnover)) r.revenue else r.cash.turnover) * 0.85 + r.revenue * 0.15;
                r.cash.reserves = 0;
                r.cash.disbursed = 0;
                r.cash.arrears = 0;
                r.cash.delinquent = 0;
                for (employers) |*e| {
                    const share = if (capacity != 0) e.staff * (e.weight / e.units) / capacity else e.units / 10;
                    e.sales = r.revenue * share;
                    e.made = (local + r.supplied) * share;
                    e.payroll = base * (if (r.cash.workers != 0) e.cash.workers / r.cash.workers else e.units / 10) + e.premium;
                    e.cost = e.payroll + supplies * e.sales + (r.cost - r.cash.payroll - supplies * r.revenue) * e.units / 10;
                    e.capacity = r.capacity * e.units / 10;
                    e.subsidy = r.cash.subsidy * e.units / 10;
                    e.profit = e.sales - e.cost;
                    e.losses = if (e.profit < 0) e.losses + 1 else 0;
                    e.cash.payroll = e.payroll;
                    e.cash.disbursed = e.payroll;
                    e.cash.subsidy = e.subsidy;
                    biz.settleCash(&e.cash, payroll, e.profit, e.sales, e.capacity);
                    r.cash.reserves += e.cash.reserves;
                    r.cash.arrears += e.cash.arrears;
                    r.cash.disbursed += e.cash.disbursed;
                    r.cash.delinquent = @max(r.cash.delinquent, e.cash.delinquent);
                }
            }
            r.losses = if (r.profit < 0) r.losses + 1 else 0;
            r.rate = if (r.demand == 0) 0 else if (r.losses >= 3) 0.8 else 1;
            r.reason = if (r.demand == 0) 0 else if (r.losses >= 3) 1 else if (r.revenue < 0.98 * r.demand) 2 else 3;
        }
    }
    return true;
}

test "network rejects a partial sector and out of bounds destinations" {
    var data: [5 + stride]f64 = @splat(0);
    data[0..5].* = .{ 1, 1, 0, 1, 1 };
    data[6] = 1;
    try std.testing.expect(!network(&data));
    try std.testing.expect(!network(data[0 .. data.len - 1]));
}
