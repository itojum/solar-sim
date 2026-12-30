// Monthly ferry manifests and thermal colony plans. Routing, execution and
// actual payment remain ordered transactions on shared ship and bank books.
const std = @import("std");

fn table(comptime T: type, data: []f64) ?[]T {
    if (data.len % (@sizeOf(T) / 8) != 0) return null;
    return @ptrCast(data);
}
const Ferry = extern struct {
    residents: f64,
    crew: f64,
    budget: f64,
    repairs: f64,
    demand: f64,
    stock: [3]f64,
    held: [3]f64,
    price: [3]f64,
    mass: [3]f64,
    leaving: f64,
    joining: f64,
    load: [3]f64,
    bill: f64,
    payload: f64,
    funded: f64,
};
pub fn stations(data: []f64) bool {
    const ferries = table(Ferry, data) orelse return false;
    for (ferries) |*f| {
        f.leaving = f.residents / 6;
        f.joining = f.leaving + @max(0, f.crew - f.residents);
        const demand = [_]f64{ @max(f.crew, f.residents) * (0.08 / 1000.0), f.repairs, f.demand };
        f.bill = 0;
        f.payload = 0;
        for (0..3) |i| {
            f.load[i] = @min(f.stock[i], @max(0, 3 * demand[i] - f.held[i]));
            f.bill += f.load[i] * f.price[i];
            f.payload += f.load[i] * f.mass[i];
        }
        f.funded = if (f.budget < f.bill) 0 else 1;
    }
    return true;
}

const Market = extern struct {
    // water, metal, energy, food, fuel
    price: [5]f64,
    reference: f64,
    rent: f64,
    vacant: f64,
    fuel: f64,
    au: f64,
    reserves: f64,
    fn wage(m: Market) f64 {
        const saving = @min(0.2 * m.reference, m.rent * @max(0, 1 - m.vacant / 0.1));
        return @max(0.3, 1.3 * m.reference) - saving;
    }
    fn monthly(m: Market, people: f64) f64 {
        return m.price[1] + 2 * m.price[2] + people * (m.wage() + 0.06 * m.price[0] + 0.03 * m.price[3]);
    }
    fn tariff(m: Market, saved: f64, run: f64, recovery: f64) f64 {
        return @min(saved * m.price[4] * 0.65, run * 1.3 + recovery);
    }
    fn forecast(m: Market, recovery: f64) f64 {
        if (m.reserves <= 0) return 0;
        const saved = @min(m.fuel, @min(1.4, 1 / (m.au * m.au))) * 30;
        return m.tariff(saved, m.monthly(10), recovery);
    }
    fn value(m: Market, goods: [5]f64) f64 {
        var amount: f64 = 0;
        for (goods, m.price) |n, p| amount += n * p;
        return amount;
    }
};

const Bid = extern struct {
    market: Market,
    kit: [5]f64,
    delivery: [5]f64,
    stock: [5]f64,
    reserve: [5]f64,
    cost: f64,
    run: f64,
    net: f64,
};
pub fn bids(data: []f64) bool {
    const rows = table(Bid, data) orelse return false;
    for (rows) |*b| {
        const m = b.market;
        b.cost = m.value(b.kit) + m.value(b.delivery);
        b.run = m.monthly(10);
        const income = m.forecast(b.cost / 60);
        b.net = income - b.run - b.cost / 60;
        if (!(b.net > 0) or m.reserves < income or m.forecast(0) == 0) b.net = 0;
        for (0..5) |i| {
            const floor: f64 = if (i == 1 or i == 4) 0.2 else 0.4;
            if (b.stock[i] - (b.kit[i] + b.delivery[i]) < floor * b.reserve[i]) b.net = 0;
        }
    }
    return true;
}

const Operation = extern struct {
    market: Market,
    active: f64,
    previous: f64,
    people: f64,
    meter: f64,
    old_meter: f64,
    age: f64,
    construction: f64,
    trial: f64,
    surplus: f64,
    idle: f64,
    modules: f64,
    flight: f64,
    project: f64,
    funds: f64,
    target: f64,
    arrears: f64,
    operator: f64,
    fee: f64,
    margin: f64,
    jobs: f64,
    wage: f64,
    supply: f64,
    expand: f64,
    headcount: f64,
    add: f64,
    hardware: f64,
    water: f64,
    food: f64,
    retire: f64,
};
pub fn operations(data: []f64) bool {
    const rows = table(Operation, data) orelse return false;
    for (rows) |*o| {
        const m = o.market;
        const recovery = if (o.age <= 60 * 30) o.construction / 60 else 0;
        const run = if (o.active != 0) m.monthly(o.previous) else 0;
        const delta = @max(0, o.meter - o.old_meter);
        o.fee = if (m.reserves > 0) @min(m.reserves * 0.1, m.tariff(delta, run, recovery)) else 0;
        // Forecast the operator's retained fee and the project balance after
        // paying out excess revenue. The host posts the real transfer once.
        var funds = o.funds;
        var service: f64 = 0;
        if (o.fee > 0) {
            const available = if (o.project != 0) @max(0, funds + o.fee - o.target - o.arrears) else o.fee;
            if (o.operator != 0 and o.arrears == 0) service = @min(0.05 * o.fee, available);
            funds += o.fee - service;
            funds -= @max(0, funds - o.target - o.arrears);
        }
        o.margin = if (o.active != 0) o.fee - service + o.trial - run - recovery else 0;
        o.surplus = if (o.previous != 0 and o.margin > 0) o.surplus + o.margin else 0;
        const viable = o.active != 0 and m.reserves > 0 and o.arrears == 0 and
            (o.project == 0 or o.people != 0 or o.flight != 0 or funds >= m.monthly(10)) and m.forecast(0) > m.monthly(10);
        o.idle = if (!viable or (o.previous != 0 and (o.margin < 0 or o.people < o.previous))) o.idle + 1 else 0;
        o.jobs = if (o.idle >= 2) @max(0, o.people - 10) else o.people;
        o.wage = m.wage();
        o.retire = if (o.people == 0 and o.idle >= 6) 1 else 0;
        o.supply = if (viable and o.idle == 0 and o.flight == 0) 1 else 0;
        const expand = o.people == 0 or (o.surplus > m.monthly(o.people) * 3 and o.people < 50);
        o.expand = if (expand) 1 else 0;
        o.headcount = if (expand) @min(50, o.people + 10) else o.people;
        o.add = if (o.headcount > o.modules * 10) 1 else 0;
        o.hardware = 5 * o.add;
        o.water = 0.24 * o.headcount;
        o.food = 0.12 * o.headcount;
    }
    return true;
}

test "ferries use local stocks and retain enough for the next two crossings" {
    var data: [25]f64 = @splat(0);
    data[0..5].* = .{ 6, 12, 15, 3, 2 };
    data[5..8].* = .{ 0, 5, 6 };
    data[8..11].* = .{ 0, 1, 2 };
    data[11..14].* = .{ 1, 2, 2 };
    try std.testing.expect(stations(&data));
    try std.testing.expectEqualSlices(f64, &.{ 1, 7, 0, 5, 4, 18, 0, 0 }, data[17..]);
    try std.testing.expect(!stations(data[0..24]));
}

test "a viable project expands and an unpaid operator cannot expand" {
    var data: [40]f64 = @splat(0);
    data[4] = 2;
    data[5] = 0.15;
    data[8..12].* = .{ 100, 1, 1000, 1 };
    try std.testing.expect(operations(&data));
    try std.testing.expectEqual(10, data[34]);
    try std.testing.expectEqual(1, data[32]);
    data[26] = 1;
    try std.testing.expect(operations(&data));
    try std.testing.expectEqual(0, data[32]);
    try std.testing.expectEqual(1, data[20]);
    var offer: [34]f64 = @splat(0);
    offer[0..11].* = data[0..11].*;
    try std.testing.expect(bids(&offer));
    try std.testing.expect(offer[33] > 0);
    offer[12] = 10;
    try std.testing.expect(bids(&offer));
    try std.testing.expectEqual(0, offer[33]);
}
