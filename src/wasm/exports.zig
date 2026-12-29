const std = @import("std");
fn size(v: f64, limit: usize) ?usize {
    if (v >= 0 and v <= @as(f64, @floatFromInt(limit)) and @floor(v) == v) return @intFromFloat(v);
    return null;
}

// The sparse ledger lists only destinations and origin ledgers with
// shipments this month. Combine manifests in vessel order before last mile.
pub fn afloat(data: []f64) bool {
    if (data.len == 0) return false;
    const n = size(data[0], data.len - 1) orelse return false;
    if (n == 0 or (data.len - 1 - n) % 3 != 0) return false;
    const sums = data[1..][0..n];
    @memset(sums, 0);
    var j: usize = 1 + n;
    while (j < data.len) : (j += 3) {
        const slot = size(data[j], n - 1) orelse return false;
        sums[slot] += data[j + 1] * data[j + 2];
    }
    return true;
}

const Factory = extern struct {
    capacity: f64,
    cost: f64,
    built: f64,
    output: f64,
    overhead: f64,
    orders: f64,
    value: f64,
};
const Pair = extern struct { idx: f64, freight: f64, duty: f64, net: f64 };
// Each product's offers precede its buyers. A buyer consumes the remaining
// capacity proportionally, so later buyers never count a line twice.
pub fn processing(data: []f64) bool {
    if (data.len < 1) return false;
    const caution = data[0];
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < 2) return false;
        const n = size(rest[0], (rest.len - 2) / 7) orelse return false;
        const m = size(rest[1], (rest.len - 2) / 3) orelse return false;
        if (n == 0) return false;
        const offers: []Factory = @ptrCast(rest[2..][0 .. 7 * n]);
        rest = rest[2 + 7 * n ..];
        for (0..m) |_| {
            if (rest.len < 3) return false;
            const gap = rest[0];
            const bid = rest[1];
            const count = size(rest[2], (rest.len - 3) / 4) orelse return false;
            const pairs: []Pair = @ptrCast(rest[3..][0 .. 4 * count]);
            rest = rest[3 + 4 * count ..];
            var room: f64 = 0;
            for (pairs) |*p| {
                const o = offers[size(p.idx, n - 1) orelse return false];
                p.net = -std.math.inf(f64);
                if (bid <= caution * o.cost or o.orders >= o.capacity or bid / caution - p.freight <= o.cost) continue;
                p.net = bid / ((1 + p.duty) * caution) - p.freight;
                if (p.net > o.cost) room += o.capacity - o.orders;
            }
            if (!(room > 0)) continue;
            const fraction = @min(1, gap / room);
            for (pairs) |p| {
                const o = &offers[@intFromFloat(p.idx)];
                if (!(p.net > o.cost)) continue;
                const qty = (o.capacity - o.orders) * fraction;
                o.orders += qty;
                o.value += qty * p.net;
            }
        }
        for (offers) |*o| {
            if (!(o.orders > 0)) continue;
            o.value /= o.orders;
            if (o.built == 0) {
                o.orders = @min(o.output, o.orders);
                if (!(o.orders * (o.value - o.cost) - o.overhead > 0)) o.orders = 0;
            }
        }
    }
    return true;
}
const Buyer = extern struct { gap: f64, bid: f64, used: f64, made: f64, depletion: f64, price: f64, cost: f64, rivals: f64 };
const Mine = extern struct {
    count: f64,
    cost: f64,
    scale: f64,
    normal: f64,
    lines: f64,
    digging: f64,
    available: f64,
    supply: f64,
    rated: f64,
    gap: f64,
    best: f64,
    orders: f64,
    room: f64,
    price: f64,
};
const Sale = extern struct { idx: f64, freight: f64, duty: f64, flow: f64, net: f64 };
// All mines see the same destination shortage. First establish paying
// capacity by buyer. Then divide the prospective flow among those rivals.
pub fn mines(data: []f64) bool {
    if (data.len < 1) return false;
    const caution = data[0];
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < 2) return false;
        const n = size(rest[0], (rest.len - 2) / 8) orelse return false;
        const m = size(rest[1], (rest.len - 2) / 14) orelse return false;
        if (n == 0) return false;
        const buyers: []Buyer = @ptrCast(rest[2..][0 .. n * 8]);
        rest = rest[2 + n * 8 ..];
        const start = rest;
        for (0..2) |pass| {
            rest = start;
            for (0..m) |_| {
                if (rest.len < 14) return false;
                const mine: *Mine = @ptrCast(&rest[0]);
                const count = size(mine.count, (rest.len - 14) / 5) orelse return false;
                const sales: []Sale = @ptrCast(rest[14..][0 .. count * 5]);
                rest = rest[14 + count * 5 ..];
                if (pass == 0) {
                    mine.rated = @max(mine.scale * mine.normal * mine.lines / mine.digging, mine.available);
                    for (sales) |*p| {
                        const b = &buyers[size(p.idx, n - 1) orelse return false];
                        if (b.bid / caution <= mine.cost or b.bid / caution - p.freight <= mine.cost) continue;
                        const duty = (1 + p.duty) * caution;
                        const net = b.bid / duty - p.freight;
                        if (!(net > mine.cost)) continue;
                        mine.gap += b.gap;
                        mine.best = @max(mine.best, net);
                        const later = @min(b.price, b.cost) / duty - p.freight;
                        const own = if (later > mine.cost) @min(b.made, b.used) else 0;
                        const flow = @max(0, b.used - b.made) + @max(0, b.depletion) / 12;
                        p.flow = flow + own;
                        if (p.flow > 0) {
                            p.net = (flow * net + own * later) / p.flow;
                            b.rivals += mine.rated;
                        }
                    }
                    mine.orders = @max(0, @min(1.5 * mine.rated - mine.supply, mine.gap));
                } else {
                    for (sales) |p| {
                        if (!(p.flow > 0)) continue;
                        const rivals = buyers[@intFromFloat(p.idx)].rivals;
                        if (!(rivals > 0)) continue;
                        const part = p.flow * mine.rated / rivals;
                        mine.room += part;
                        mine.price += part * p.net;
                    }
                    if (mine.room > 0) mine.price /= mine.room;
                }
            }
        }
    }
    return true;
}

// Plan before taking funds. No mine can draw from another port's budget.
// A retry with current credit is needed only for a cash shortfall.
const Purchase = extern struct {
    monthly: f64,
    load: f64,
    supply: f64,
    net: f64,
    ask: f64,
    inquiries: f64,
    owner: f64,
    expires: f64,
    last: f64,
    monthly_limit: f64,
    contract_price: f64,
    active: f64,
    price: f64,
    surplus: f64,
    stock: f64,
    held: f64,
    available: f64,
    funds: f64,
    share: f64,
    cash: f64,
    credit: f64,
    action: f64,
    free: f64,
    paid: f64,
    borrowed: f64,
    value: f64,
    quantity: f64,
};
pub fn purchase(data: []f64) bool {
    if (data.len < 2 or (data.len - 2) % 27 != 0) return false;
    const day = data[0];
    const months = data[1];
    const rows: []Purchase = @ptrCast(data[2..]);
    for (rows) |*r| {
        r.action = 0;
        r.free = 0;
        const firm = @min(r.monthly, r.supply);
        const renew = r.owner == 0 or day >= r.expires;
        const inquiry = if (r.net > @max(r.ask, if (renew) @as(f64, 0) else r.contract_price)) r.inquiries else 0;
        const demand = firm + inquiry;
        if (r.active == 0 or !(demand > 0 and r.price > 0)) continue;
        r.action = 1;
        if (renew) {
            r.monthly_limit = demand;
            r.contract_price = r.price;
            r.expires = day + 360;
            r.action = 2;
        } else if (day - r.last < 30) continue;
        const room = @min(r.surplus, r.stock, @max(firm * months, r.load) + inquiry * months) - r.held;
        r.free = @min(room, r.available - r.funds / r.price, @min(r.monthly_limit, demand) * r.share);
        const ask = r.free * r.contract_price;
        if (!(ask > 0)) continue;
        r.paid = @min(ask, @max(0, r.cash));
        r.borrowed = @min(ask - r.paid, r.credit);
        r.value = r.paid + r.borrowed;
        r.quantity = @min(r.free, r.value / r.contract_price);
    }
    return true;
}

test "aggregate invoice prices and incoming quantities without mixing their destinations" {
    var x = [_]f64{ 2, 0, 0, 0, 2, 3, 1, 3, 1, 0, 7, 1 };
    try std.testing.expect(afloat(&x));
    try std.testing.expectEqual([2]f64{ 13, 3 }, x[1..3].*);
    x[3] = 2;
    try std.testing.expect(!afloat(&x));
}
test "split spare capacity after each buyer and reject an unprofitable workshop" {
    var x = [_]f64{ 1.25, 2, 2, 8, 1, 1, 0, 0, 0, 0, 4, 1, 0, 1, 100, 0, 0, 6, 10, 2, 0, 1, 0, 0, 1, 1, 0, 0, 10, 10, 1, 0, 2, 0, 0 };
    try std.testing.expect(processing(&x));
    try std.testing.expectEqual(@as(f64, 8), x[8]);
    try std.testing.expectEqual(@as(f64, 6.5), x[9]);
    try std.testing.expectEqual(@as(f64, 0), x[15]);
    try std.testing.expect(!processing(x[0 .. x.len - 1]));
}
test "divide the mine prospect including cheaper displacement according to rival capacities" {
    var x = [_]f64{ 1.25, 1, 2, 10, 25, 10, 6, 24, 20, 15, 0, 1, 2, 2, 2, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 2, 2, 3, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0 };
    try std.testing.expect(mines(&x));
    try std.testing.expectEqual(@as(f64, 10), x[10]);
    try std.testing.expectEqual(@as(f64, 5), x[22]);
    try std.testing.expectEqual(@as(f64, 4.8), x[23]);
    try std.testing.expectEqual(@as(f64, 15), x[24]);
    try std.testing.expectEqual(@as(f64, 7.2), x[42]);
}
test "only unshipped ore consumes capacity and fresh credit cannot exceed the remaining price" {
    var x = [_]f64{ 100, 3, 2, 7, 1, 20, 10, 3, 0, 0, 99, 0, 0, 1, 10, 12, 40, 4, 9, 5, 1, 6, 12, 0, 0, 0, 0, 0, 0 };
    try std.testing.expect(purchase(&x));
    try std.testing.expectEqual(@as(f64, 460), x[9]);
    try std.testing.expectEqual([6]f64{ 2, 4, 6, 12, 18, 1.8 }, x[23..29].*);
}
