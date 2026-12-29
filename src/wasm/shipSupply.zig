const std = @import("std");
const Goods = [5]f64;
fn take(comptime T: type, rows: *[]f64, count: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(count >= 0 and count <= @as(f64, @floatFromInt(rows.len / width)) and @floor(count) == count)) return null;
    const words = @as(usize, @intFromFloat(count)) * width;
    const result: []T = @ptrCast(rows.*[0..words]);
    rows.* = rows.*[words..];
    return result;
}
fn fits(mass: f64, volume: f64, max_mass: f64, max_volume: f64) bool {
    return @max(mass / max_mass, volume / max_volume) <= 1 + 1e-10;
}
fn wear(days: f64, dv: f64) f64 {
    return 0.011 + days / 12000 + dv / 390;
}
fn rate(tech: f64, paid: f64, nav: f64) f64 {
    return (1 - 0.42 * @min(1, @max(0, paid))) / (1 + 0.11 * (tech - 1) + 0.045 * (nav - 1));
}
fn buildDays(mass: f64) f64 {
    return 14 + 8 * @sqrt(mass);
}
fn value(cost: Goods, prices: Goods) f64 {
    var sum: f64 = 0;
    for (cost, prices) |qty, price| sum += qty * price;
    return sum;
}
fn enough(stock: Goods, cost: Goods, reserve: [2]f64, fraction: f64) bool {
    for (stock, cost, 0..) |qty, bill, i| {
        const floor = if (i == 1) reserve[0] * fraction else if (i == 4) reserve[1] * fraction else 0;
        if (!(bill >= 0 and qty >= bill + floor)) return false;
    }
    return true;
}
const Yard = extern struct {
    level: f64,
    tech: f64,
    engine: f64,
    limit: f64,
    energy: f64,
    moon: f64,
    crew: f64,
    slots: f64,
    orders: f64,
    plant: f64,
    stock: Goods,
    reserve: [2]f64,
    prices: Goods,
    held: [4]f64,
    parts: [4]f64,
    used: [4]f64,
    unit: [4]f64,
    cost: Goods,
    bill: [4]f64,
    duration: f64,
    price: f64,
    recovered: f64,
    fn quote(y: *Yard, mass: f64, refit: bool) void {
        const factor = 1 - y.level * @as(f64, if (y.moon != 0) 0.065 else 0.045);
        const metal = mass * factor;
        y.recovered = if (refit) 0 else @min(metal * @min(0.04, y.crew * 0.001), y.crew * 0.2);
        y.cost = if (refit) .{ 0, mass, mass * 1.2, 0, 0 } else .{ 0.006 * mass, metal - y.recovered, 0.6 * mass * factor * (1 - 0.09 * (y.energy - 1)), 0, 0 };
        y.bill = .{ 0.012 * mass, 0.1 * mass, 0.004 * mass, 0.006 * mass };
        y.duration = @ceil(buildDays(mass) / @max(0.1, y.level));
        y.price = value(y.cost, y.prices);
        for (y.bill, y.unit) |n, p| y.price += n * p;
    }
    fn commit(y: *Yard, margin: f64) bool {
        if (y.plant == 0 or !enough(y.stock, y.cost, y.reserve, margin)) return false;
        for (y.bill, y.held, y.parts) |n, dock, market| if (!(dock + market >= n)) return false;
        for (y.bill, 0..) |n, i| {
            const own = @min(n, y.held[i]);
            if (own > 0) y.held[i] -= own;
            const bought = n - own;
            y.parts[i] -= bought;
            y.used[i] += bought;
        }
        for (&y.stock, y.cost) |*q, c| q.* -= c;
        return true;
    }
};
const Hull = extern struct {
    mass: f64,
    volume: f64,
    dry: f64,
    wear: f64,
    days: f64,
    dv: f64,
    tech: f64,
    usage: f64,
    engine: f64,
    limit: f64,
    available: f64,
    local_limit: f64,
};
const Return = extern struct { delivery: f64, arrival: f64, mass: f64, volume: f64 };
const Demand = extern struct {
    day: f64,
    hails: f64,
    ahead: f64,
    mass: f64,
    volume: f64,
    route: f64,
    cruise: f64,
    out_days: f64,
    out_dv: f64,
    back_days: f64,
    back_dv: f64,
    paid: f64,
    nav: f64,
    tech: f64,
    limit: f64,
    service: f64,
    parked: f64,
    incoming: f64,
    orders: f64,
    refit: f64,
    min_dv: f64,
    stress: f64,
    action: f64,
    obsolete: f64,
    selected: f64,
    engine: f64,
    yard: Yard,

    fn overhaul(d: *Demand, hulls: []const Hull) bool {
        const y = &d.yard;
        if (y.plant == 0 or y.orders >= y.slots or d.service != 0) return false;
        for (hulls, 0..) |h, i| {
            if (h.usage == 0 or h.wear > 0.92 or h.available == 0 or !fits(d.mass, d.volume, h.mass, h.volume)) continue;
            const upgrade = y.engine > h.engine;
            if ((if (upgrade) y.limit else h.limit) < d.min_dv or (!upgrade and h.wear < 0.5)) continue;
            const restored = @min(h.wear, @max(h.wear * 0.55, h.days / 36000 + h.dv / 1170));
            if ((!upgrade and restored >= h.wear) or !(restored + d.stress * rate(h.tech, d.paid, d.nav) < 1)) continue;
            const mass = h.dry * (@as(f64, if (upgrade) 0.23 else 0) + 0.2 * h.wear);
            if (!(mass > 0 and std.math.isFinite(mass))) continue;
            y.quote(mass, true);
            if (!y.commit(0.1)) continue;
            d.action = if (upgrade) 6 else 5;
            d.selected = @floatFromInt(i);
            d.engine = @max(y.engine, h.engine);
            return true;
        }
        return false;
    }
};
// Each hail consumes one expected delivery, in-flight return or order.
// A replacement never retires the incumbent until a purchase is confirmed.
pub fn survey(data: []f64) bool {
    var rows = data;
    const d = &(take(Demand, &rows, 1) orelse return false)[0];
    const parked = take(Hull, &rows, d.parked) orelse return false;
    const incoming = take(Return, &rows, d.incoming) orelse return false;
    const orders = take(f64, &rows, d.orders) orelse return false;
    if (rows.len != 0) return false;
    d.action = 0;
    d.obsolete = -1;
    if (d.refit != 0) {
        _ = d.overhaul(parked);
        return true;
    }
    d.min_dv = if (d.route == 0) 0 else @max(if (d.cruise != 0) 0 else d.out_dv, d.back_dv);
    d.stress = if (d.route == 0) 0 else wear(d.out_days, d.out_dv) + wear(d.back_days, d.back_dv);
    if (d.ahead == 0) d.hails += 1;
    var worst: f64 = 0;
    for (parked, 0..) |h, i| {
        const tech = if (h.usage != 0) h.tech else d.tech;
        const usable = if (d.route != 0) h.wear + d.stress * rate(tech, d.paid, d.nav) < 1 else h.wear < 0.7;
        if (d.ahead == 0 and fits(d.mass, d.volume, h.mass, h.volume) and h.local_limit >= d.min_dv and usable) return true;
        if (h.wear >= 0.7 and h.wear > worst) {
            d.obsolete = @floatFromInt(i);
            worst = h.wear;
        }
    }
    const needed = if (d.ahead != 0) std.math.inf(f64) else d.hails;
    var due: f64 = 0;
    for (incoming) |r| {
        if (r.delivery != 0 or (r.arrival <= d.day + 30 and fits(d.mass, d.volume, r.mass, r.volume))) due += 1;
        if (due >= needed) {
            d.action = 1;
            return true;
        }
    }
    if (d.route != 0 and d.overhaul(parked)) return true;
    if (d.parked > d.limit or (d.parked == d.limit and d.obsolete < 0)) return true;
    for (orders) |service| {
        due += 1;
        if (due >= needed) {
            d.action = if (service != 0) 3 else 2;
            return true;
        }
    }
    d.action = 4;
    return true;
}

const Supplier = extern struct {
    local: f64,
    closed: f64,
    allowed: f64,
    radius: f64,
    yard: f64,
    slips: f64,
    orders: f64,
    hulls: f64,
    selected: f64,
};
// Keep scan order for ties, and make at most three Lambert lookups for
// candidate suppliers. Building at the same supplier is the fallback.
pub fn rank(data: []f64) bool {
    if (data.len < 8) return false;
    data[4..8].* = @splat(-1);
    var best: [3]f64 = @splat(std.math.inf(f64));
    var rows = data[8..];
    var site: f64 = 0;
    while (rows.len > 0) : (site += 1) {
        const b = &(take(Supplier, &rows, 1) orelse return false)[0];
        const parked = take(Hull, &rows, b.hulls) orelse return false;
        if (data[4] < 0 and b.local != 0 and b.closed != 0) data[4] = site;
        if (b.allowed == 0 or !(parked.len > 1 or (b.yard > 0 and b.slips > b.orders))) continue;
        const score = @abs(data[3] - b.radius) + @as(f64, if (b.local != 0) 0 else 2);
        if (score >= best[2]) continue;
        var j: usize = 2;
        while (j > 0 and score < best[j - 1]) : (j -= 1) {
            best[j] = best[j - 1];
            data[5 + j] = data[4 + j];
        }
        best[j] = score;
        data[5 + j] = site;
        b.selected = -1;
        var lowest = std.math.inf(f64);
        if (parked.len > 1) for (parked, 0..) |h, i| {
            if (h.available == 0 or !(h.limit >= data[2]) or !fits(data[0], data[1], h.mass, h.volume) or h.wear >= lowest) continue;
            b.selected = @floatFromInt(i);
            lowest = h.wear;
        };
    }
    return true;
}
const Design = extern struct { level: f64, mass: f64, volume: f64, dry: f64 };
const Bid = extern struct {
    mass: f64,
    volume: f64,
    stress: f64,
    min_dv: f64,
    gain: f64,
    paid: f64,
    nav: f64,
    foreign: f64,
    budget: f64,
    prospect: f64,
    action: f64,
    design: f64,
    dry: f64,
    months: f64,
    yard: Yard,
};
pub fn build(data: []f64) bool {
    var rows = data;
    const r = &(take(Bid, &rows, 1) orelse return false)[0];
    if (rows.len % 4 != 0) return false;
    const classes: []const Design = @ptrCast(rows);
    r.action = 0;
    const y = &r.yard;
    if (r.prospect == 0 and y.orders >= y.slots) {
        r.action = 1;
        return true;
    }
    for (classes, 0..) |c, i| {
        if (c.level > y.tech or !fits(r.mass, r.volume, c.mass, c.volume)) continue;
        r.design = @floatFromInt(i);
        r.dry = c.dry * (1 - 0.1 * (y.tech - 1));
        y.quote(r.dry, false);
        if (y.limit < r.min_dv or (r.stress > 0 and (0.5 * r.gain) / (r.stress * rate(y.tech, 1, 1)) < y.price)) return true;
        if (!(r.stress * rate(y.tech, r.paid, r.nav) < 1)) return true;
        if (r.prospect != 0) {
            r.months = @ceil(buildDays(r.dry) / 30);
            r.action = 3;
        } else if (r.dry > 0 and std.math.isFinite(r.dry) and (r.foreign == 0 or r.budget >= y.price * 1.08) and y.commit(0.15)) r.action = 2;
        return true;
    }
    return true;
}

const Ferry = extern struct {
    day: f64,
    arrival: f64,
    dv: f64,
    tech: f64,
    wear: f64,
    paid: f64,
    nav: f64,
    target_paid: f64,
    stress: f64,
    hull: f64,
    energy: f64,
    lift: f64,
    exhaust: f64,
    asset: f64,
    foreign: f64,
    buyer: f64,
    seller: f64,
    bill: f64,
    receipts: f64,
    days: f64,
    used: f64,
    maintenance: f64,
    metal_price: f64,
    limit: f64,
    stock: Goods,
    reserve: [2]f64,
    prices: Goods,
    cost: Goods,
    price: f64,
    ok: f64,
};
pub fn ferry(data: []f64) bool {
    if (data.len != @sizeOf(Ferry) / 8) return false;
    const f: *Ferry = @ptrCast(data.ptr);
    f.ok = 0;
    const time = f.arrival - f.day;
    const fatigue = wear(time, f.dv) * rate(f.tech, f.paid, f.nav);
    const worn = f.wear + fatigue;
    if (worn >= 1 or (f.stress != 0 and !(worn + f.stress * rate(f.tech, f.target_paid, f.nav) < 1))) return true;
    const upkeep = @max(0, @min(1, f.paid)) * (1 + 3 * (f.wear * f.wear));
    const water = f.hull * (0.006 + 0.000018 * time);
    const energy = f.hull * (0.075 * upkeep + time * 0.00055) * (1 - 0.09 * (f.energy - 1));
    const metal = f.hull * (0.012 * upkeep + time * 0.000026 * upkeep);
    const burn = f.dv * (1 - 0.035 * (f.nav - 1)) + f.lift;
    const fuel = (f.hull + water + 0.28 * energy) * std.math.expm1(burn / f.exhaust) * 0.032;
    f.cost = .{ water, metal, energy, 0, fuel };
    if (!enough(f.stock, f.cost, f.reserve, 0.12)) return true;
    const expense = value(f.cost, f.prices);
    f.price = 0;
    if (f.foreign != 0) {
        f.price = f.asset * (1 - f.wear) * 1.08 + expense;
        if (!(f.buyer >= f.price and std.math.isFinite(f.seller))) return true;
        f.buyer -= f.price;
        f.seller += f.price;
        f.bill += f.price;
        f.receipts += f.price;
    }
    for (&f.stock, f.cost) |*n, c| n.* -= c;
    f.asset = if (f.price != 0) f.price else f.asset + expense;
    f.days = f.days + f.arrival - f.day;
    f.used += f.dv;
    f.wear = worn;
    f.maintenance += metal * f.metal_price;
    f.limit -= f.dv;
    f.ok = 1;
    return true;
}

test "packed dimensions, tied remote yards preserve order" {
    try std.testing.expectEqual(50 * 8, @sizeOf(Yard));
    try std.testing.expectEqual(76 * 8, @sizeOf(Demand));
    try std.testing.expectEqual(64 * 8, @sizeOf(Bid));
    try std.testing.expectEqual(43 * 8, @sizeOf(Ferry));
    var data: [8 + 4 * 9]f64 = @splat(0);
    for (0..4) |i| data[8 + 9 * i ..][0..9].* = .{ 1, 0, 1, 2, 1, 1, 0, 0, 0 };
    try std.testing.expect(rank(&data));
    try std.testing.expectEqualSlices(f64, &.{ -1, 0, 1, 2 }, data[4..8]);
    try std.testing.expect(!rank(data[0 .. data.len - 1]));
}
test "incoming hulls precede overhaul or construction" {
    var d: [80]f64 = @splat(0);
    d[3] = 45;
    d[4] = 100;
    d[17] = 1;
    d[76..80].* = .{ 0, 30, 64, 150 };
    try std.testing.expect(survey(&d));
    try std.testing.expectEqual(1, d[22]);
    try std.testing.expectEqual(1, d[1]);
}
test "insufficient buyer cash never removes parts" {
    var d: [68]f64 = @splat(0);
    d[64..68].* = .{ 1, 64, 92, 4 };
    const b: *Bid = @ptrCast(&d);
    b.foreign = 1;
    b.yard.tech = 1;
    b.yard.energy = 1;
    b.yard.plant = 1;
    b.yard.slots = 1;
    b.yard.prices = @splat(1);
    b.yard.parts = @splat(10);
    b.yard.stock = @splat(10);
    try std.testing.expect(build(&d));
    try std.testing.expectEqual(0, b.action);
    try std.testing.expectEqual(10, b.yard.parts[0]);
    b.budget = 100;
    try std.testing.expect(build(&d));
    try std.testing.expectEqual(2, b.action);
    try std.testing.expect(b.yard.parts[0] < 10);
}
test "foreign ferry settles both treasuries" {
    var d: [43]f64 = @splat(0);
    const f: *Ferry = @ptrCast(&d);
    f.tech = 1;
    f.nav = 1;
    f.paid = 1;
    f.energy = 1;
    f.exhaust = 4.5;
    f.stock = @splat(100);
    f.buyer = 50;
    f.foreign = 1;
    f.asset = 10;
    try std.testing.expect(ferry(&d));
    try std.testing.expectEqual(1, f.ok);
    try std.testing.expectEqual(f.bill, f.receipts);
    try std.testing.expectEqual(50, f.buyer + f.seller);
}
