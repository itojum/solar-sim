// Opening orders are functions of the physical store, not future receipts.
// Pending shipments are subtracted when a caller consults the order.
const std = @import("std");
pub const Store = extern struct {
    index: f64,
    held: f64,
    reserve: f64,
    target: f64,
    made: f64,
    used: f64,
    spoiled: f64,
    unpaid: f64,
    replacement: f64,
    cargo: f64,
    price: f64,
    unit: f64,
    robot: f64,
    local: f64,
};
pub fn demand(s: Store) struct { goal: f64, displaced: f64, wanted: f64 } {
    const i = s.index;
    const basic = i < 5;
    const machine = i == 25 or i == 26;
    const processed = (i >= 15 and i <= 26) or (i >= 28 and i <= 36);
    const goal = if (basic) @min(s.reserve, s.target) else s.target - s.cargo;
    const safe = s.held >= 0.68 * s.target and s.made > 0;
    var displaced: f64 = 0;
    if (safe) {
        if (processed and s.replacement > 0) {
            displaced = @max(0, @min(s.made, s.used - s.spoiled - s.unpaid));
        } else if (i < 15) {
            displaced = s.made + if (basic) @max(0, s.reserve - s.target) else 0;
        }
    }
    const refill = @min(goal + displaced - s.held, s.used);
    const wanted = @min(@as(f64, if (machine) 0.25 else 0.22) * goal, @max(0.68 * goal - s.held, refill));
    return .{ .goal = goal, .displaced = displaced, .wanted = wanted };
}
pub fn orders(s: Store) [4]f64 {
    const i = s.index;
    const basic = i < 5;
    const machine = i == 25 or i == 26;
    const strategic = i == 13 or i >= 37;
    const parts = i >= 34 and i <= 36;
    const d = demand(s);
    const goal = d.goal;
    const wanted = d.wanted;
    const safe = s.held >= 0.68 * s.target and s.made > 0;
    const store = if (basic) s.target else goal;
    const floor = store * @as(f64, if (machine) 0.25 else if (strategic) 0.95 else if (parts) 0.4 else 0.7);
    const planned = @max(0, s.used - s.made);
    const lot = store * @as(f64, if (machine) 0.25 else 0.18) + s.cargo;
    const spare = if (store + s.cargo > 0) @min(s.held - @max(floor, planned), lot) else 0;
    const price = if (basic and s.local == 0) s.price * (1 + std.math.clamp(0.8 - s.held / @max(1, s.target), -0.25, 0.4)) else s.price;
    var bid = if (i == 26) @min(price, s.robot) else price;
    if (safe and s.replacement >= 0) {
        bid = @min(bid, if (i >= 28 and i <= 32) s.replacement * 0.9 else s.replacement);
    }
    return .{ wanted, spare, bid, @max(price, s.unit) };
}

pub const Pair = extern struct {
    ask: f64,
    bid: f64,
    freight: f64,
    grade: f64,
    retained: f64,
    duty: f64,
    preference: f64,
    fixed: f64,
};
pub fn quote(x: Pair) [5]f64 {
    const reject = [5]f64{ 0, 0, 0, 0, 0 };
    if (!(x.retained > 0 and x.grade > 0 and x.ask + x.freight < x.bid)) return reject;
    const floor = (x.ask + x.freight) / x.retained;
    const gross = 1 + x.duty;
    const bid = x.bid * @min(1, x.grade) / gross;
    if (!(floor < bid)) return reject;
    const price = if (x.fixed < 0) (floor + bid) / 2 else x.fixed;
    if (!(price > 0) or (x.fixed >= 0 and !(floor < price and price <= bid))) return reject;
    const unit = price * gross;
    const landed = unit / x.grade;
    return .{ price, unit, landed, landed * x.preference, price * x.retained - x.freight };
}

test "do not count unpaid or spoiled withdrawals as replaceable orders" {
    var s = std.mem.zeroes(Store);
    s.index = 28;
    s.held = 100;
    s.target = 100;
    s.made = 30;
    s.used = 22;
    s.spoiled = 2;
    s.unpaid = 3;
    s.replacement = 10;
    s.price = 12;
    try std.testing.expectEqual([4]f64{ 17, 18, 9, 12 }, orders(s));
    s.cargo = 6;
    try std.testing.expectEqual(@as(f64, 11), orders(s)[0]);
}
test "a fixed price covers spoilage and must still fit the duty inclusive bid" {
    var p = Pair{ .ask = 5, .bid = 25, .freight = 1, .grade = 1, .retained = 0.5, .duty = 0.25, .preference = 1, .fixed = 12 };
    try std.testing.expectEqual(@as(f64, 0), quote(p)[0]);
    p.fixed = 20;
    try std.testing.expectEqual([5]f64{ 20, 25, 25, 25, 9 }, quote(p));
    p.fixed = 20.01;
    try std.testing.expectEqual(@as(f64, 0), quote(p)[0]);
}

// The full catalogue uses the monthly buffer. Keep the cost and original
// holdings intact for invalidation by subsequent deliveries.
pub fn catalogue(data: []f64) bool {
    const width = @sizeOf(Store) / 8;
    if (data.len % width != 0) return false;
    const stores: []Store = @ptrCast(data);
    for (stores) |*s| {
        const result = orders(s.*);
        for (result) |v| if (!std.math.isFinite(v)) return false;
        s.reserve = result[0];
        s.target = result[1];
        s.made = result[2];
        s.used = result[3];
    }
    return true;
}
