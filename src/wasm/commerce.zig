const std = @import("std");

fn index(v: f64, n: usize) ?usize {
    if (v >= 0 and v < @as(f64, @floatFromInt(n)) and v == @floor(v)) return @intFromFloat(v);
    return null;
}

// A single slot space holds incoming units, owner credit and resale hold
// shares. Read deposits first, then vessels, road deliveries and trucks.
pub fn manifest(data: []f64) bool {
    if (data.len < 3) return false;
    const n = index(data[0], data.len - 2) orelse return false;
    if ((data.len - 3 - n) % 4 != 0) return false;
    const totals = data[3..][0..n];
    @memset(totals, 0);
    var j: usize = 3 + n;
    while (j < data.len) : (j += 4) {
        const k = index(data[j], n) orelse return false;
        const qty = data[j + 1];
        totals[k] += if (data[j + 2] < 0) qty else @max(data[j + 2] / data[1], data[j + 3] / data[2]) * qty;
    }
    return true;
}

// Yard premiums can only start while both the factory and port shortages
// are positive after accounting for cargo already bound for this port.
const Dock = extern struct { target: f64, goal: f64, shelved: f64, stock: f64, pending: f64, wanted: f64, since: f64 };
pub fn docks(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % 7 != 0) return false;
    const rows: []Dock = @ptrCast(data[1..]);
    for (rows) |*r| {
        const gap = @max(0, r.goal - r.shelved) - r.stock - r.pending;
        if (r.target > 0 and gap > 0 and r.wanted - r.pending > 0) {
            if (r.since < 0) r.since = data[0];
        } else r.since = -1;
    }
    return true;
}

const Bid = extern struct {
    id: f64,
    source: f64,
    owner: f64,
    body: f64,
    ask: f64,
    gross: f64,
    grade: f64,
    local: f64,
    cap: f64,
    need: f64,
    free: f64,
    hold: f64,
    forecast: f64,
    capacity: f64,
    available: f64,
    plan: f64,
    ready: f64,
    distance: f64,
    mass: f64,
    risk: f64,
    quantity: f64,
    score: f64,
    estimate: f64,
    bid: f64,
    fn precedes(_: void, a: Bid, b: Bid) bool {
        if (a.estimate != b.estimate) return a.estimate < b.estimate;
        if (a.score != b.score) return a.score > b.score;
        if (a.source != b.source) return a.source < b.source;
        return a.id < b.id;
    }
};
// One ladder per (buyer,item). Snapshot the complete spot survey before
// dispatch, retaining no references to mutable host objects.
pub fn bids(data: []f64) bool {
    var rest = data;
    while (rest.len > 0) {
        const n = index(rest[0], 1 + (rest.len - 1) / 24) orelse return false;
        const rows: []Bid = @ptrCast(rest[1..][0 .. 24 * n]);
        var accepted: usize = 0;
        for (rows) |r| {
            const freight = r.mass * (0.5 + 0.35 * r.distance);
            var bid = r.local;
            if (r.cap > bid and r.grade >= 1 and std.math.isFinite(r.gross)) {
                const landed = (r.ask + freight) * r.gross;
                if (landed > bid) bid = @min(r.cap, landed * 1.1);
            }
            const net = bid * @min(1, r.grade) / r.gross;
            const qty = @min(r.need, r.free, r.hold);
            if (!(net > r.ask and qty > 0)) continue;
            const gap = @max(0, r.forecast - r.capacity);
            const unused = @max(0, r.available - r.plan);
            const complement = @min(qty, gap, unused) / qty;
            const score = (r.ready * qty * (net - r.ask) * (1 + 0.4 * complement)) / (1 + r.distance * (0.2 + r.mass / bid));
            const o = &rows[accepted];
            o.* = r;
            o.quantity = qty;
            o.score = score;
            o.estimate = ((r.ask + freight) * r.gross) / r.grade;
            o.bid = bid;
            accepted += 1;
        }
        rest[0] = @floatFromInt(accepted);
        rest = rest[1 + 24 * n ..];
        if (accepted < 2) continue;
        std.mem.sortUnstable(Bid, rows[0..accepted], {}, Bid.precedes);
        const head = rows[0];
        if (rows[1].estimate > head.estimate * 1.08 or head.risk == 0) continue;
        for (1..accepted) |j| {
            const r = rows[j];
            if (r.estimate > head.estimate * (1 + head.risk)) break;
            if (r.owner == head.owner or r.body != head.body) continue;
            std.mem.copyBackwards(Bid, rows[1 .. j + 1], rows[0..j]);
            rows[0] = r;
            break;
        }
    }
    return true;
}

// Pilot status: ready, inbound, cancelled, waiting, ordered. A partial kit
// never spends funds or claims any position in the loading queue.
pub fn pilots(data: []f64) bool {
    if (data.len == 0) return false;
    const day = data[0];
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < 5) return false;
        const n = index(rest[0], 1 + (rest.len - 5) / 7) orelse return false;
        const rows: [][7]f64 = @ptrCast(rest[5..][0 .. 7 * n]);
        var missing = false;
        var partial = false;
        var inbound = false;
        var book: f64 = 0;
        var cost: f64 = 0;
        for (rows) |*r| {
            r[6] = 0;
            if (r[1] >= r[0]) continue;
            if (r[2] > 0) inbound = true;
            const gap = r[0] - r[1] - r[2];
            if (gap <= 0) continue;
            missing = true;
            r[6] = 1;
            if (r[3] < 0) {
                partial = true;
            } else {
                const qty = @min(gap, r[3]);
                cost += qty * r[4];
                book += qty * r[5];
            }
        }
        if (!missing) {
            rest[4] = if (inbound) 1 else 0;
        } else {
            const margin = rest[1];
            const age = day - rest[2];
            const delay = margin * (age + 30) / 360;
            const replace = if (partial or cost > rest[3]) std.math.inf(f64) else cost - book;
            rest[4] = if (age >= 360 or @min(replace, delay) >= margin) 2 else if (replace > delay) 3 else 4;
        }
        rest = rest[5 + 7 * n ..];
    }
    return true;
}

const Entry = extern struct {
    id: f64,
    score: f64,
    pilot: f64,
    essential: f64,
    from: f64,
    to: f64,
    delayed: f64,
    suppliers: f64,
    count: f64,
    position: f64,
    head: f64,
    ahead: f64,
    fn scoreOrder(_: void, a: Entry, b: Entry) bool {
        if (a.score != b.score) return a.score > b.score;
        return a.id < b.id;
    }
    fn kitOrder(_: void, a: Entry, b: Entry) bool {
        return a.head < b.head or (a.head == b.head and a.position < b.position);
    }
};
const Port = extern struct { segment: f64, first: f64, ahead: f64, protected: f64 };
// A pilot's inputs share the earliest position within each uninterrupted
// stretch. Earlier essential orders also protect every possible supplier.
pub fn queue(data: []f64) bool {
    if (data.len < 2) return false;
    const p = index(data[0], 1 + (data.len - 2) / 4) orelse return false;
    const ports: []Port = @ptrCast(data[2..][0 .. 4 * p]);
    @memset(ports, .{ .segment = -1, .first = 0, .ahead = 0, .protected = 0 });
    const rest = data[2 + 4 * p ..];
    const n = index(data[1], 1 + rest.len / 12) orelse return false;
    const rows: []Entry = @ptrCast(rest[0 .. 12 * n]);
    const ids = rest[12 * n ..];
    std.mem.sortUnstable(Entry, rows, {}, Entry.scoreOrder);
    var segment: f64 = 0;
    var bundled = false;
    for (rows, 0..) |*r, j| {
        if (r.essential != 0) segment += 1;
        r.position = @floatFromInt(j);
        r.head = r.position;
        if (r.pilot != 0) {
            const to = &ports[index(r.to, p) orelse return false];
            if (to.segment != segment) {
                to.segment = segment;
                to.first = r.position;
            } else {
                bundled = true;
                r.head = to.first;
            }
        }
    }
    if (bundled) std.mem.sortUnstable(Entry, rows, {}, Entry.kitOrder);
    for (rows) |*r| {
        const to = &ports[index(r.to, p) orelse return false];
        const from = &ports[index(r.from, p) orelse return false];
        if (r.essential != 0) {
            to.protected = 1;
            const start = index(r.suppliers, ids.len + 1) orelse return false;
            const count = index(r.count, ids.len - start + 1) orelse return false;
            for (ids[start..][0..count]) |id| ports[index(id, p) orelse return false].protected = 1;
        }
        r.ahead = if (r.delayed != 0 and to.protected == 0 and from.protected == 0) to.ahead else -1;
        if (r.delayed != 0) to.protected = 1;
        to.ahead += 1;
    }
    return true;
}

const Cargo = extern struct {
    id: f64,
    filled: f64,
    fn first(_: void, a: Cargo, b: Cargo) bool {
        return a.filled > b.filled or (a.filled == b.filled and a.id < b.id);
    }
};
pub fn quays(data: []f64) bool {
    if (data.len == 0) return false;
    const day = data[0];
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < 4) return false;
        const n = index(rest[0], 1 + (rest.len - 4) / 2) orelse return false;
        const cargo: []Cargo = @ptrCast(rest[4..][0 .. 2 * n]);
        var filled: f64 = 0;
        for (cargo) |c| filled += c.filled;
        const wait = @min(180, 0.5 * rest[2]);
        rest[3] = if (filled >= 1 or day - rest[1] >= if (wait < 30) @as(f64, 0) else wait) 1 else 0;
        std.mem.sortUnstable(Cargo, cargo, {}, Cargo.first);
        rest = rest[4 + 2 * n ..];
    }
    return true;
}

test "manifest accumulates direct and resale cargo against the same owner" {
    var data = [_]f64{ 2, 64, 92, 0, 0, 0, 15, -1, 0, 1, 8, 4, 1, 0, 7, -1, 0 };
    try std.testing.expect(manifest(&data));
    try std.testing.expectEqual([2]f64{ 22, 0.5 }, data[3..5].*);
    data[5] = 2;
    try std.testing.expect(!manifest(&data));
}

test "close a waiting dock when inbound cargo fully covers the dock or the port" {
    var d = [_]f64{ 80, 10, 6, 1, 3, 2, 3, 10, 10, 6, 1, 3, 1, 2, -1, 10, 6, 0, 3, 1, 1, 40 };
    try std.testing.expect(docks(&d));
    try std.testing.expectEqual(@as(f64, -1), d[7]);
    try std.testing.expectEqual(@as(f64, 80), d[14]);
    try std.testing.expectEqual(@as(f64, -1), d[21]);
}

test "exclude unprofitable bids and promote a nearby alternative on the same body" {
    var d: [1 + 24 * 4]f64 = @splat(0);
    d[0] = 4;
    const rows: []Bid = @ptrCast(d[1..]);
    for (rows, 0..) |*r, i| {
        r.id = @floatFromInt(i);
        r.source = r.id;
        r.ask = 10 + r.id * 0.25;
        r.owner = r.id;
        r.gross = 1;
        r.grade = 1;
        r.local = 20;
        r.cap = 20;
        r.need = 6;
        r.free = 8;
        r.hold = 4;
        r.ready = 1;
        r.risk = 0.08;
    }
    rows[1].body = 1;
    rows[3].grade = 0.1;
    try std.testing.expect(bids(&d));
    try std.testing.expectEqual(@as(f64, 3), d[0]);
    try std.testing.expectEqual(@as(f64, 2), rows[0].id);
    try std.testing.expectEqual(@as(f64, 0), rows[1].id);
    try std.testing.expectEqual(@as(f64, 38), rows[0].score);
}

test "a partial kit waits, fully covered cargo is inbound, a funded replacement is ordered" {
    var d = [_]f64{ 60, 1, 120, 30, 80, 0, 8, 2, 2, -1, 1, 1, 0, 1, 120, 30, 80, 0, 8, 2, 6, -1, 1, 1, 0, 1, 120, 30, 80, 0, 8, 2, 2, 4, 2, 1, 0 };
    try std.testing.expect(pilots(&d));
    try std.testing.expectEqual(@as(f64, 3), d[5]);
    try std.testing.expectEqual(@as(f64, 1), d[17]);
    try std.testing.expectEqual(@as(f64, 4), d[29]);
    try std.testing.expectEqual(@as(f64, 1), d[36]);
}

test "a pilot never crosses a food bid and every essential supplier is protected" {
    var d: [2 + 3 * 4 + 5 * 12 + 2]f64 = @splat(0);
    d[0] = 3;
    d[1] = 5;
    const rows: []Entry = @ptrCast(d[14..74]);
    for (rows, 0..) |*r, i| {
        r.id = @floatFromInt(i);
        r.score = 10 - r.id;
        r.from = 1;
        r.to = 0;
    }
    rows[0].pilot = 1;
    rows[2].pilot = 1;
    rows[3].essential = 1;
    rows[3].count = 2;
    rows[3].to = 1;
    rows[4].pilot = 1;
    rows[4].delayed = 1;
    rows[4].from = 2;
    d[74] = 1;
    d[75] = 2;
    try std.testing.expect(queue(&d));
    try std.testing.expectEqual(@as(f64, 2), rows[1].id);
    try std.testing.expectEqual(@as(f64, 4), rows[4].id);
    try std.testing.expectEqual(@as(f64, -1), rows[4].ahead);
}

test "a partly loaded route waits half the passage and sails with the largest lot first" {
    var d = [_]f64{ 90, 2, 30, 120, 0, 0, 0.25, 1, 0.5, 1, 60, 120, 0, 0, 0.5 };
    try std.testing.expect(quays(&d));
    try std.testing.expectEqual(@as(f64, 1), d[4]);
    try std.testing.expectEqual(@as(f64, 1), d[5]);
    try std.testing.expectEqual(@as(f64, 0), d[12]);
}
