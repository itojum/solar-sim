const std = @import("std");
pub const Agreement = extern struct {
    closed: f64,
    ended: f64,
    transit: f64,
    owner: f64,
    open: f64,
    misses: f64,
    expires: f64,
    delivered: f64,
    renewed: f64,
    demand: f64,
    local: f64,
    next: f64,
    status: f64,
    due: f64,
};
// 0 untouched, 1 erase a retired contract, 2 invalid ownership or market,
// 3 missed six times, 4 wait for receipt, 5 lapse, 6 renegotiate.
pub fn due(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % 14 != 0) return false;
    const day = data[0];
    const rows: []Agreement = @ptrCast(data[1..]);
    for (rows) |*r| review(r, day);
    return true;
}

pub fn review(r: *Agreement, day: f64) void {
    r.status = 0;
    r.due = 0;
    if (r.closed != 0) {
        if (r.transit == 0 and day - r.ended >= 90) r.status = 1;
        return;
    }
    if (r.owner == 0 or r.open == 0) {
        r.status = 2;
        return;
    }
    if (r.misses >= 6) {
        r.status = 3;
        return;
    }
    if (day >= r.expires) {
        if (r.transit > 0 and r.delivered <= r.renewed) {
            r.status = 4;
        } else if (r.demand == 0 or r.misses >= 3 or r.delivered <= r.renewed) {
            r.status = 5;
            return;
        } else r.status = 6;
    }
    if (r.local != 0 and r.next <= day) r.due = 1;
}

pub const Obligation = extern struct {
    next: f64,
    misses: f64,
    blockade: f64,
    reprice: f64,
    scheduled: f64,
    quantity: f64,
    interval: f64,
    basic: f64,
    balance: f64,
    used: f64,
    made: f64,
    status: f64,
    amount: f64,
};
// Reserve deposits sequentially on the host. Neither payment nor refund
// changes the underlying demand or contractual delivery interval.
pub fn orders(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % 13 != 0) return false;
    const day = data[0];
    const rows: []Obligation = @ptrCast(data[1..]);
    for (rows) |*r| order(r, day);
    return true;
}

pub fn demandFor(balance: f64, used: f64, made: f64) f64 {
    return @max(0, -balance * 30, used - made, used * 0.2);
}

pub fn order(r: *Obligation, day: f64) void {
    const demand = demandFor(if (r.basic != 0) r.balance else 0, r.used, r.made);
    reserve(r, day, demand);
}

pub fn reserve(r: *Obligation, day: f64, demand: f64) void {
    r.amount = -1;
    r.status = 0;
    if (r.next <= day) {
        r.misses += 1;
        r.next = if (r.scheduled >= 0) r.scheduled else day + 30;
        r.status = if (r.misses >= 6) 4 else if (r.blockade != 0) 1 else if (demand != 0) 2 else 3;
    }
    if (r.misses > 1 or r.blockade != 0 or r.reprice != 0 or !(demand > 0)) return;
    r.amount = @min(demand, r.quantity * 30 / r.interval);
}
const Route = extern struct {
    id: f64,
    active: f64,
    misses: f64,
    next: f64,
    slot: f64,
    essential: f64,
    priority: f64,
    profit: f64,
    rank: f64,
    fn before(_: void, a: Route, b: Route) bool {
        if (a.rank != b.rank) return a.rank > b.rank;
        if (a.priority != b.priority) return a.priority > b.priority;
        if (a.next != b.next) return a.next < b.next;
        if (a.profit != b.profit) return a.profit > b.profit;
        return a.id < b.id;
    }
};
// Booked routes can drop out at the intervening slot review, including
// because of another refund. Rank only the slots which survived review.
pub fn routes(data: []f64) bool {
    if (data.len < 3 or (data.len - 3) % 9 != 0) return false;
    const rows: []Route = @ptrCast(data[3..]);
    const day = data[0];
    if (data[1] == 0) {
        for (rows) |*r| {
            if (r.active == 0 or r.misses >= 6) {
                r.rank = -1;
                continue;
            }
            const booked = r.slot >= 0 and r.slot <= day;
            if (booked) r.next = @min(r.next, r.slot);
            r.rank = if (booked) 2 else if (r.next <= day) 1 else 0;
        }
        // With no reserved slots the due list can be ranked immediately.
        if (data[2] == 0) std.mem.sortUnstable(Route, rows, {}, Route.before);
    } else {
        for (rows) |*r| r.rank = if (data[2] == 0) 0 else if (r.essential != 0) 2 else r.slot;
        std.mem.sortUnstable(Route, rows, {}, Route.before);
    }
    return true;
}
test "expiry distinguishes a pending first shipment from repricing and a retired agreement" {
    var x = [_]f64{ 100, 0, 0, 1, 1, 1, 0, 100, 0, 0, 3, 1, 99, 0, 0, 0, 0, 0, 1, 1, 0, 100, 5, 4, 3, 1, 101, 0, 0, 1, 10, 0, 1, 1, 0, 100, 0, 0, 1, 1, 99, 0, 0 };
    try std.testing.expect(due(&x));
    try std.testing.expectEqual([2]f64{ 4, 1 }, x[13..15].*);
    try std.testing.expectEqual([2]f64{ 6, 0 }, x[27..29].*);
    try std.testing.expectEqual([2]f64{ 1, 0 }, x[41..43].*);
}
test "monthly call-offs are bounded by demand, misses and the voyage interval" {
    var x = [_]f64{ 60, 60, 0, 0, 0, 90, 12, 90, 1, -1, 2, 0, 0, 0, 50, 5, 0, 0, -1, 2, 30, 0, 0, 20, 1, 0, 0 };
    try std.testing.expect(orders(&x));
    try std.testing.expectEqual(@as(f64, 90), x[1]);
    try std.testing.expectEqual([2]f64{ 2, 4 }, x[12..14].*);
    try std.testing.expectEqual([2]f64{ 4, -1 }, x[25..27].*);
}
test "slots set earlier dates but essential orders precede surviving reservations" {
    var x = [_]f64{ 100, 0, 1, 0, 1, 0, 130, 90, 0, 1, 5, 0, 1, 1, 0, 80, -1, 1, 0, 1, 0 };
    try std.testing.expect(routes(&x));
    try std.testing.expectEqual(@as(f64, 90), x[6]);
    x[1] = 1;
    x[7] = 1;
    x[16] = 0;
    try std.testing.expect(routes(&x));
    try std.testing.expectEqual(@as(f64, 1), x[3]);
}
