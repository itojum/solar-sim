const std = @import("std");
fn size(v: f64, max: usize) ?usize {
    if (v >= 0 and v <= @as(f64, @floatFromInt(max)) and v == @floor(v)) return @intFromFloat(v);
    return null;
}
fn index(v: f64, n: usize) ?usize {
    return if (n == 0) null else size(v, n - 1);
}
// Resolve slot refunds against actual port or successor treasury balances.
// A refund can restore a negative balance before a later departure is tested.
const Slot = extern struct { source: f64, target: f64, market: f64, closed: f64, demand: f64, unavailable: f64, next: f64, until: f64, count: f64, fee: f64, cancel: f64 };
const Balance = extern struct { cash: f64, touched: f64 };
pub fn slots(data: []f64) bool {
    if (data.len < 5) return false;
    const n = size(data[4], (data.len - 5) / 2) orelse return false;
    const cash: []Balance = @ptrCast(data[5..][0 .. 2 * n]);
    const rest = data[5 + 2 * n ..];
    if (rest.len % 11 != 0) return false;
    const rows: []Slot = @ptrCast(rest);
    for (rows) |*r| {
        const a = &cash[index(r.source, n) orelse return false];
        const b = &cash[index(r.target, n) orelse return false];
        const drop = r.market != 0 and (r.closed != 0 or !(r.demand > 0));
        const fail = r.market != 0 and !drop and (r.unavailable != 0 or a.cash < 0 or data[0] > r.next + 30);
        r.cancel = 0;
        if (!fail and r.market != 0 and !drop and data[0] <= r.until + 30) continue;
        const refund = r.count * r.fee;
        const penalty = if (fail) @min(@max(0, a.cash), 0.1 * refund) else if (drop) -0.1 * refund else 0;
        a.cash += -penalty;
        b.cash += refund + penalty;
        a.touched = 1;
        b.touched = 1;
        data[1] += refund;
        data[2] += penalty;
        data[3] += r.count;
        r.cancel = 1;
    }
    return true;
}

// One port at a time. The first pass reserves existing holds for the
// average round trip. The second chooses at most one profitable order.
const Trade = extern struct { count: f64, mass: f64, volume: f64, available: f64, used: f64, maximum: f64, ask: f64, flow: f64 };
const Route = extern struct { id: f64, quantity: f64, interval: f64, cycle: f64, open: f64, bid: f64, gross: f64, fee: f64, units: f64 };
pub fn fleets(data: []f64) bool {
    if (data.len < 3) return false;
    const mass = data[0];
    const volume = data[1];
    const months = data[2];
    var rest = data[3..];
    while (rest.len != 0) {
        if (rest.len < 5) return false;
        const count = size(rest[0], rest.len / 8) orelse return false;
        const ships = size(rest[1], rest.len / 2) orelse return false;
        const port = rest[0..5];
        rest = rest[5..];
        var lines = rest;
        var shortage: f64 = 0;
        for (0..count) |_| {
            if (rest.len < 8) return false;
            const t: *Trade = @ptrCast(&rest[0]);
            rest = rest[8..];
            const n = size(t.count, rest.len / 9) orelse return false;
            const routes: []Route = @ptrCast(rest[0 .. n * 9]);
            rest = rest[n * 9 ..];
            var flow: f64 = 0;
            var days: f64 = 0;
            for (routes) |r| {
                flow += 30 * r.quantity / r.interval;
                days += r.cycle;
            }
            t.flow = @min(flow, @max(0, t.available - t.used));
            if (!(t.flow > 0)) continue;
            const carried = t.flow * days / t.count / 30;
            shortage += @max(t.mass * carried / mass, t.volume * carried / volume);
        }
        if (rest.len < 2 * ships) return false;
        for (0..ships) |_| {
            if (rest[1] < 0.7) shortage -= rest[0] / mass;
            rest = rest[2..];
        }
        port[2] = -1;
        port[4] = 0;
        if (!(shortage > 0)) continue;
        for (0..count) |_| {
            const t: *const Trade = @ptrCast(&lines[0]);
            const n: usize = @intFromFloat(t.count);
            const routes: []const Route = @ptrCast(lines[8..][0 .. 9 * n]);
            lines = lines[8 + 9 * n ..];
            if (!(t.flow > 0)) continue;
            const limit = @min(shortage * mass / t.mass, shortage * volume / t.volume);
            const quantity = @min(t.maximum, limit, months * t.flow);
            for (routes) |r| {
                if (r.open == 0) continue;
                const margin = quantity * (r.bid / r.gross - t.ask);
                const gain = margin + if (r.fee != 0 and margin > 0) r.fee * @min(1, quantity / r.units) else 0;
                if (gain > port[4]) {
                    port[2] = r.id;
                    port[3] = quantity;
                    port[4] = gain;
                }
            }
        }
    }
    return true;
}
// The first exporting port opens its country's line of credit. Each debtor
// reduces that same account. Capacity, unlike money, belongs to one desk.
pub fn desks(data: []f64) bool {
    if (data.len == 0) return false;
    const n = size(data[0], data.len - 1) orelse return false;
    const funds = data[1..][0..n];
    var rest = data[1 + n ..];
    while (rest.len > 0) {
        if (rest.len < 6) return false;
        const d = rest[0..6];
        rest = rest[6..];
        const count = size(d[4], rest.len / 2) orelse return false;
        const k = index(d[0], n) orelse return false;
        funds[k] += @min(0, d[1]);
        var capacity = d[2] - d[3];
        for (0..count) |_| {
            capacity -= rest[0] * rest[1];
            rest = rest[2..];
        }
        d[5] = @max(0, capacity);
    }
    return true;
}

pub fn carry(data: []f64) bool {
    if (data.len < 1) return false;
    const now = data[0];
    var rest = data[1..];
    while (rest.len != 0) {
        if (rest.len < 4) return false;
        const n = size(rest[0], (rest.len - 4) / 4) orelse return false;
        const desk = rest[0..4];
        rest = rest[4..];
        desk[3] = 0;
        for (0..n) |_| {
            const row = rest[0..4];
            rest = rest[4..];
            row[0] = @min(row[0], row[1]);
            if (!(row[0] > 0) or now <= row[2]) continue;
            const rent = (now - row[2]) * row[0] * (0.006 * row[3]);
            desk[1] -= rent;
            desk[2] += rent;
            desk[3] = 1;
            row[2] = now;
        }
    }
    return true;
}
// Port IDs arrive in lexical order so equal bids keep the first desk.
pub fn survey(data: []f64) bool {
    if (data.len < 1) return false;
    const n = size(data[0], (data.len - 1) / 3) orelse return false;
    var rest = data[1..];
    if (rest.len % (6 + 3 * n) != 0) return false;
    while (rest.len != 0) {
        const item = rest[0..6];
        rest = rest[6..];
        var floor = std.math.inf(f64);
        var price: f64 = 0;
        item[2] = -1;
        for (0..n) |j| {
            const d = rest[0..3];
            rest = rest[3..];
            if (d[0] > 0 and d[1] > price) {
                price = d[1];
                item[2] = @floatFromInt(j);
                item[3] = d[0];
            }
            floor = @min(floor, d[2]);
        }
        item[4] = price;
        item[5] = floor;
        if (floor >= price or price * item[0] / 1.25 - item[1] <= floor) item[2] = -1;
    }
    return true;
}
const Desk = extern struct { owner: f64, capacity: f64 };
pub fn allocate(data: []f64) bool {
    if (data.len < 2) return false;
    const n = size(data[0], data.len - 2) orelse return false;
    const funds = data[2..][0..n];
    const m = size(data[1], (data.len - 2 - n) / 2) orelse return false;
    const offices: []Desk = @ptrCast(data[2 + n ..][0 .. 2 * m]);
    var rest = data[2 + n + 2 * m ..];
    while (rest.len != 0) {
        if (rest.len < 10) return false;
        const item = rest[0..10];
        rest = rest[10..];
        const count = size(item[0], rest.len / 6) orelse return false;
        item[6] = -1;
        item[7] = item[2];
        for (0..count) |_| {
            const d = rest[0..6];
            rest = rest[6..];
            const desk = offices[index(d[0], m) orelse return false];
            const cash = funds[index(desk.owner, n) orelse return false];
            if (!(desk.capacity > 0 and cash > 0) or item[3] * item[4] / 1.25 - item[5] <= d[1]) continue;
            const bid = (item[3] / d[2]) * item[4] / 1.25 - d[3] - item[5];
            if (!(bid > item[7] and bid > d[1])) continue;
            const quantity = @min(item[1], cash / bid, desk.capacity * d[4], d[5]);
            if (!(quantity > 0)) continue;
            item[6] = d[0];
            item[7] = bid;
            item[8] = quantity;
        }
        if (item[6] >= 0) {
            const desk = &offices[@intFromFloat(item[6])];
            desk.capacity -= item[9] * item[8];
            funds[@intFromFloat(desk.owner)] -= item[7] * item[8];
        }
    }
    return true;
}
// Bid and handling limits are live at dispatch. Store both sides of the
// replacement-price threshold so an earlier export can change the choice.
pub fn renew(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % 14 != 0) return false;
    var rest = data[1..];
    while (rest.len != 0) : (rest = rest[14..]) {
        const demand = @max(rest[1] - rest[2], rest[1] * 0.2);
        const cost = rest[3] * (1 + rest[4]);
        const cap = if (rest[8] >= 28 and rest[8] <= 32 and rest[6] != 0) rest[6] * 0.9 else rest[6];
        rest[10] = if (rest[0] != 0 and demand > 0 and rest[5] > cost) 1 else 0;
        rest[11] = if (rest[2] > 0 and !(cap > cost)) rest[9] * 0.68 else std.math.inf(f64);
        rest[12] = rest[7] + 1;
        rest[13] = data[0] + @min(90, 30 * rest[12]);
    }
    return true;
}

test "slot penalty paid by one port can rescue another outstanding reservation" {
    var x = [_]f64{ 100, 0, 0, 0, 2, 100, 0, -1, 0, 0, 1, 1, 0, 2, 0, 30, 120, 2, 10, 0, 1, 0, 1, 0, 1, 0, 120, 140, 1, 5, 0 };
    try std.testing.expect(slots(&x));
    try std.testing.expectEqual([3]f64{ 20, 2, 2 }, x[1..4].*);
    try std.testing.expectEqual([4]f64{ 98, 1, 21, 1 }, x[5..9].*);
    try std.testing.expectEqual(@as(f64, 1), x[19]);
    try std.testing.expectEqual(@as(f64, 0), x[30]);
}
test "one remaining hold and a prepaid premium determine the order for this port" {
    var x = [_]f64{ 100, 200, 3, 1, 1, -1, 0, 0, 1, 1, 1, 100, 0, 1000, 3, 0, 2, 100, 30, 60, 1, 5, 1, 4, 100, 100, 0 };
    try std.testing.expect(fleets(&x));
    try std.testing.expectEqual([3]f64{ 2, 100, 204 }, x[5..8].*);
    x[25] = 200;
    try std.testing.expect(fleets(&x));
    try std.testing.expectEqual(@as(f64, -1), x[5]);
}
test "rent is assessed against surviving physical stock, once per month" {
    var x = [_]f64{ 10, 1, 100, 10, 0, 12, 10, 5, 2 };
    try std.testing.expect(carry(&x));
    try std.testing.expectEqual([2]f64{ 99.4, 10.6 }, x[2..4].*);
    try std.testing.expect(carry(&x));
    try std.testing.expectEqual(@as(f64, 0), x[4]);
    var y = [_]f64{ 1, 100, 0, -50, 2, 0.5, 1, 0, 0.1, 10, 0, 3, 1, 0, 0, 0 };
    try std.testing.expect(desks(&y));
    try std.testing.expectEqual(@as(f64, 50), y[1]);
    try std.testing.expectEqual(@as(f64, 0.5), y[7]);
}
test "resale only reserves the winning bid and keeps demand, available funds and volume live" {
    var x = [_]f64{ 3, 1, 0, 0, 0, 0, 0, 0, 0, 4, 10, 20, 10, 11, 20, 40 };
    try std.testing.expect(survey(&x));
    try std.testing.expectEqual([4]f64{ 1, 10, 20, 4 }, x[3..7].*);
    var y = [_]f64{ 1, 2, 100, 0, 1, 0, 1, 2, 10, 4, 20, 1, 0, -1, 0, 0, 0.1, 0, 5, 1, 1, 30, 20, 1, 5, 1, 0, 30, 20 };
    try std.testing.expect(allocate(&y));
    try std.testing.expectEqual([3]f64{ 1, 16, 6.25 }, y[13..16].*);
    try std.testing.expectEqual(@as(f64, 0), y[2]);
    try std.testing.expectEqual(@as(f64, 0.375), y[6]);
}
test "defer an uneconomic line until reserves fall and saturate the retry wait" {
    var x = [_]f64{ 400, 1, 10, 20, 19, 0, 25, 20, 4, 30, 100, 0, 0, 0, 0 };
    try std.testing.expect(renew(&x));
    try std.testing.expectEqual([4]f64{ 1, 68, 5, 490 }, x[11..15].*);
}
