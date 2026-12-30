const std = @import("std");

const Candidate = extern struct {
    product: f64,
    inputs: f64,
    stock: f64,
    target: f64,
    used: f64,
    price: f64,
    cost: f64,
    offer: f64,
    volume: f64,
    fixed: f64,
    capacity: f64,
    age: f64,
    freight: f64,
    catalogue: f64,
    share: f64,
    recent: f64,
    forecast: f64,
    trend: f64,
    orders: f64,
    inquiries: f64,
    blocked: f64,
};
fn covers(c: Candidate) bool {
    const normal = (0.28 * c.catalogue + 0.48 * c.cost + 0.24 * c.cost) * (1.82 / @as(f64, 1.4));
    const observed = c.trend + c.orders + c.inquiries;
    const sales = @min(@max(c.capacity, c.share * c.recent), c.forecast, observed + 0.15 * @max(0, c.forecast - observed));
    return sales * (@min(c.price - c.freight, normal) - c.cost) >= c.fixed;
}
// Select the highest scoring new line after the local restrictions and
// lazy cost postings. Ties stay in catalogue order.
pub fn choose(data: []f64) bool {
    if (data.len < 3 or (data.len - 3) % (@sizeOf(Candidate) / 8) != 0) return false;
    const rows: []const Candidate = @ptrCast(data[3..]);
    var best: f64 = 0;
    data[2] = -1;
    for (rows) |c| {
        const scarcity = @max(0, 1 - c.stock / @max(1e-6, c.target));
        const demand: f64 = if (c.target > 0 or c.used > 0) 1 else 0.2;
        const margin = c.volume * (c.offer - c.cost) - c.fixed;
        const abroad = margin > 0;
        const critical = data[1] != 0 and c.product >= 34 and c.product <= 36;
        if (!std.math.isNan(c.age) and (c.age < 360 or (scarcity == 0 and !abroad) or c.inputs < 1 or (c.target == 0 and !abroad) or @max(c.price, if (abroad) c.offer else 0) < c.cost * 1.1 or (!abroad and !critical and !covers(c)))) continue;
        if (c.blocked != 0) continue;
        const expected = @max(c.price, if (abroad) c.cost + margin / c.capacity else 0) / @max(0.001, c.cost);
        if (expected < 1.04 and !critical) continue;
        if (!abroad and demand < 1 and expected < 1.2) continue;
        const score = (1 + @rem(data[0] * 17 + c.product * 13, 23) / 50) * (if (abroad) 1 else demand) * (0.3 + c.inputs) * (1 + scarcity) * @min(4, expected) + @as(f64, if (critical) 6 else 0);
        if (score > best) {
            best = score;
            data[2] = c.product;
        }
    }
    return true;
}
const Project = extern struct {
    capacity: f64,
    share: f64,
    recent: f64,
    forecast: f64,
    price: f64,
    cost: f64,
    offer: f64,
    volume: f64,
    fixed: f64,
    units: f64,
    progress: f64,
    months: f64,
    bid: f64,
    bankable: f64,
    index: f64,
};
pub fn projects(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % (@sizeOf(Project) / 8) != 0) return false;
    const rows: []Project = @ptrCast(data[1..]);
    for (rows, 0..) |*p, i| {
        const local = @min(@max(p.capacity, p.share * p.recent), p.forecast) * (p.price - p.cost);
        const earnings = if (std.math.isNan(p.offer)) local else @max(local, p.volume * (p.offer - p.cost) - p.fixed);
        p.bid = earnings / @max(1e-9, p.units * (1 - p.progress / p.months));
        p.bankable = if (120 * earnings >= p.units * data[0]) 1 else 0;
        p.index = @floatFromInt(i);
        var j = i;
        while (j > 0 and rows[j].bid > rows[j - 1].bid) : (j -= 1) std.mem.swap(Project, &rows[j], &rows[j - 1]);
    }
    return true;
}

const Investment = extern struct {
    idle: f64,
    losses: f64,
    arrears: f64,
    reserves: f64,
    eligible: f64,
    capacity: f64,
    payroll: f64,
    funds: f64,
    merchant: f64,
    advanced: f64,
    float: f64,
    expansion: f64,
    target: f64,
    stock: f64,
    made: f64,
    price: f64,
    net: f64,
    cost: f64,
};
// Idle conversion follows expansion. A suspended business cannot win an
// expansion, so the two selections can share the same opening balances.
pub fn invest(data: []f64) bool {
    var rest = data;
    const width = @sizeOf(Investment) / 8;
    while (rest.len > 0) {
        if (rest.len < 8) return false;
        const n = rest[7];
        if (!(n >= 0 and n == @floor(n) and n <= @as(f64, @floatFromInt((rest.len - 8) / width)))) return false;
        const end = 8 + @as(usize, @intFromFloat(n)) * width;
        if (!investSite(rest[0..end])) return false;
        rest = rest[end..];
    }
    return true;
}
fn investSite(data: []f64) bool {
    if (data.len < 8 or (data.len - 8) % (@sizeOf(Investment) / 8) != 0) return false;
    const rows: []const Investment = @ptrCast(data[8..]);
    const units = data[0] * 0.019;
    data[4] = -1;
    data[5] = -1;
    data[6] = 0;
    data[7] = units;
    var best: f64 = 0;
    for (rows, 0..) |x, i| {
        if (data[4] < 0 and x.idle != 0 and x.losses >= 12 and x.arrears == 0 and x.reserves > 0) data[4] = @floatFromInt(i);
        if (data[3] == 0 or data[1] < units or x.eligible == 0 or x.made <= 0 or x.target <= x.stock) continue;
        const margin = @max(x.price, x.net) - x.cost;
        if (margin <= 0) continue;
        const cost = units * data[2] + x.capacity * (0.1 + 0.15 * x.expansion);
        const shortage = x.target - x.stock;
        const sales = @min(shortage, 0.05 * x.made / (1 + x.expansion));
        const free = @max(0, x.reserves - @max(x.payroll, 0.45 * x.capacity) - x.funds - x.merchant - @max(x.advanced, x.float));
        if (cost == 0 or 120 * sales * margin < cost or free < cost) continue;
        const score = shortage * margin;
        if (score > best) {
            best = score;
            data[5] = @floatFromInt(i);
            data[6] = cost;
        }
    }
    return true;
}

pub const Review = extern struct {
    scale: f64,
    normal: f64,
    price: f64,
    lines: f64,
    rate: f64,
    allowed: f64,
    target: f64,
    stock: f64,
    quote: f64,
    available: f64,
    made: f64,
    critical: f64,
    count: f64,
    fixed: f64,
    materials: f64,
    batch: f64,
    wanted: f64,
    opportunity: f64,
    overhead: f64,
};
pub fn review(data: []f64) bool {
    if (data.len < 2) return false;
    var rest = data[2..];
    const width = @sizeOf(Review) / 8;
    while (rest.len > 0) {
        if (rest.len < width) return false;
        const r: *Review = @ptrCast(rest.ptr);
        rest = rest[width..];
        if (!(r.count >= 0 and r.count <= @as(f64, @floatFromInt(rest.len / 3)) and @floor(r.count) == r.count)) return false;
        var inputs: f64 = 0;
        var ready = true;
        for (0..@intFromFloat(r.count)) |_| {
            inputs += rest[0] * rest[1];
            ready = ready and rest[2] > 0;
            rest = rest[3..];
        }
        evaluate(r, inputs, ready, data[0], data[1]);
    }
    return true;
}

// The monthly and resident routes use the same overhead, order and
// restart thresholds. Cost refresh for idle lines follows inventory sales.
pub fn evaluate(r: *Review, inputs: f64, ready: bool, energy: f64, damage: f64) void {
    const cap = r.scale * r.normal;
    r.fixed = cap * r.price * 0.012 * r.lines;
    r.overhead = r.fixed * (0.3 + 0.7 * r.rate);
    r.materials = 0;
    r.batch = 0;
    r.wanted = 0;
    r.opportunity = 0;
    const need = r.target - r.stock;
    if (r.allowed == 0 or need <= 0) r.critical = 0;
    if (r.allowed == 0) return;
    if (need > 0 and r.quote > inputs * 1.05) {
        r.wanted = 1;
        r.materials = inputs * @min(r.scale * r.lines * r.normal, need);
        r.batch = inputs * @min(@max(cap, r.available), need);
    }
    r.batch += inputs * r.made;
    if (r.rate == 0 and need > 0 and energy > 0 and damage < 0.65 and ready) r.opportunity = 1;
}

test "review keeps committed material costs and reduces overhead at idle lines" {
    var d = [_]f64{ 1, 0, 10, 2, 5, 1, 0, 1, 10, 2, 20, 12, 3, 1, 1, 0, 0, 0, 0, 0, 0, 2, 3, 1 };
    try std.testing.expect(review(&d));
    try std.testing.expectEqual(48, d[16]);
    try std.testing.expectEqual(66, d[17]);
    try std.testing.expectEqual(1, d[19]);
    try std.testing.expect(!review(d[0..23]));
}
test "finance uses the residual material bill and retains equal bids in order" {
    var d: [46]f64 = @splat(0);
    d[0] = 1;
    const rows: []Project = @ptrCast(d[1..]);
    for (rows, 0..) |*r, i| {
        r.capacity = 1;
        r.forecast = 1;
        r.price = 2;
        r.cost = 1;
        r.months = 2;
        r.units = 2;
        if (i == 2) r.progress = 1;
    }
    try std.testing.expect(projects(&d));
    try std.testing.expectEqual(2, rows[0].index);
    try std.testing.expectEqual(0, rows[1].index);
    try std.testing.expectEqual(1, rows[2].index);
    try std.testing.expectEqual(1, rows[0].bankable);
}
test "investment protects advances and picks the first convertible line" {
    var d: [44]f64 = @splat(0);
    d[0..4].* = .{ 100, 10, 1, 1 };
    d[8..12].* = .{ 1, 12, 0, 10 };
    d[26..44].* = .{ 0, 0, 0, 60, 1, 100, 0, 0, 0, 0, 0, 0, 20, 0, 20, 3, 0, 1 };
    d[7] = 2;
    try std.testing.expect(invest(&d));
    try std.testing.expectEqual(0, d[4]);
    try std.testing.expectEqual(1, d[5]);
    d[35] = 10;
    d[7] = 2;
    try std.testing.expect(invest(&d));
    try std.testing.expectEqual(-1, d[5]);
}
test "a closed line waits for twelve months even when exports cover its cost" {
    var d: [24]f64 = @splat(0);
    const c: *Candidate = @ptrCast(&d[3]);
    c.product = 15;
    c.inputs = 1;
    c.offer = 10;
    c.volume = 10;
    c.capacity = 1;
    c.cost = 1;
    try std.testing.expect(choose(&d));
    try std.testing.expectEqual(-1, d[2]);
    c.age = 360;
    try std.testing.expect(choose(&d));
    try std.testing.expectEqual(15, d[2]);
}
