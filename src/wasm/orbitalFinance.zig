// Each monthly round ranks sites against opening balances, then awards the
// winning sites in first-fundable order against the remaining shared cash.
const std = @import("std");
const Site = extern struct {
    merged: f64,
    life: f64,
    shipbuilding: f64,
    energy: f64,
    population: f64,
    unmanned: f64,
    ring: f64,
    station: f64,
    inactive: f64,
    depot: f64,
    exportable: f64,
    local_life: f64,
    occupied: f64,
    operating: f64,
    arrears: f64,
    reserves: f64,
    fuel: f64,
    eligible: f64,
};
pub fn qualify(data: []f64) bool {
    if (data.len % 18 != 0) return false;
    const sites: []Site = @ptrCast(data);
    for (sites) |*s| {
        s.eligible = if (s.merged == 0 and s.life >= 4 and s.shipbuilding >= 4 and
            s.energy >= 3 and s.population >= 6000 and s.unmanned == 0 and s.ring == 0 and
            s.station == 0 and s.inactive == 0 and s.depot == 0 and s.exportable != 0 and
            s.local_life >= 4 and s.occupied == 0 and s.operating != 0 and s.arrears == 0 and
            s.reserves > 0 and s.fuel != 0) 1 else 0;
    }
    return true;
}

const Firm = extern struct {
    cash: f64,
    capital: f64,
    debt: f64,
    closed: f64,
    overdue: f64,
    defaulted: f64,
    branches: f64,
    losses: f64,
    country: f64,
    valid_account: f64,
    invested: f64,
    paid: f64,
    changed: f64,

    fn budget(f: Firm) f64 {
        if (f.closed != 0 or f.overdue != 0 or f.defaulted != 0 or f.branches == 0 or f.losses != 0 or f.country == 0) return 0;
        return @max(0, f.cash - f.capital * 0.25 - f.debt);
    }
};
const Host = extern struct { cash: f64, bill: f64, changed: f64 };
const Group = extern struct { winner: f64, queue: f64 };
const Offer = extern struct {
    host: f64,
    group: f64,
    net: f64,
    cost: f64,
    run: f64,
    bill: f64,
    routed: f64,
    prices: [5]f64,
    supplies: [5]f64,
    reserve: f64,
    awards: [2]Award,
    public: f64,
    construction: f64,
    settled: f64,
};
const Award = extern struct { id: f64 = -1, units: f64 = 0 };
const Rank = struct {
    id: usize = 0,
    units: f64 = 0,
    access: f64 = 0,
    fn better(a: Rank, b: Rank) bool {
        return a.access > b.access or (a.access == b.access and a.units > b.units);
    }
};
fn allocate(o: *Offer, cash: f64, firms: []Firm, access: []f64) bool {
    const capital = o.cost + o.reserve;
    o.awards = .{ .{}, .{} };
    o.public = 100;
    if (o.routed != 0 and capital > 0) {
        var best = [_]Rank{ .{}, .{} };
        for (firms, access, 0..) |f, a, i| {
            if (a == 0) continue;
            const units = @floor(25 * f.budget() / capital);
            if (units < 1) continue;
            const rank = Rank{ .id = i, .units = units, .access = a };
            if (rank.better(best[0])) {
                best[1] = best[0];
                best[0] = rank;
            } else if (rank.better(best[1])) best[1] = rank;
        }
        for (best, &o.awards) |b, *award| {
            if (b.units == 0 or o.public == 0) break;
            award.id = @floatFromInt(b.id);
            award.units = @min(o.public, b.units);
            o.public -= award.units;
        }
        if (o.public < 100 and cash >= capital * o.public / 100) return true;
        o.public = 100;
        o.awards = .{ .{}, .{} };
    }
    return cash >= o.cost + 12 * o.run;
}
fn settle(o: *Offer, h: *Host, firms: []Firm) void {
    if (o.bill < 0) return; // unavailable stores
    if (o.public == 100) {
        if (h.cash < o.bill) return;
        const before = h.cash;
        h.cash -= o.bill;
        h.bill += o.bill;
        o.construction = before - h.cash;
    } else {
        // Store invoices price the combined cargo and route, whereas the
        // initial forecast values them separately. Keep both rounding orders.
        const capital = o.bill + o.reserve;
        if (!std.math.isFinite(capital) or o.bill <= 0 or o.reserve <= 0) return;
        const state = capital * o.public / 100;
        if (o.public > 0 and h.cash < state) return;
        for (o.awards) |a| {
            if (a.units == 0) continue;
            const f = firms[@intFromFloat(a.id)];
            if (f.valid_account == 0 or f.budget() < capital * a.units / 100) return;
        }
        for (o.awards) |a| {
            if (a.units == 0) continue;
            const f = &firms[@intFromFloat(a.id)];
            const cost = capital * a.units / 100;
            f.cash -= cost;
            f.invested += cost;
            f.paid += cost;
            f.changed = 1;
        }
        h.cash -= state;
        h.bill += o.bill * o.public / 100;
        o.construction = o.bill;
    }
    h.changed = 1;
    o.settled = 1;
}

fn count(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(limit))) or @floor(v) != v) return null;
    return @intFromFloat(v);
}
fn take(comptime T: type, rest: *[]f64, n: usize) ?[]T {
    const stride = @sizeOf(T) / 8;
    if (n > rest.len / stride) return null;
    const rows: []T = @ptrCast(rest.*[0 .. n * stride]);
    rest.* = rest.*[n * stride ..];
    return rows;
}
pub fn fund(data: []f64) bool {
    if (data.len < 4) return false;
    var rest = data[4..];
    const firms = take(Firm, &rest, count(data[0], data.len) orelse return false) orelse return false;
    const hosts = take(Host, &rest, count(data[1], data.len) orelse return false) orelse return false;
    const groups = take(Group, &rest, count(data[2], data.len) orelse return false) orelse return false;
    if (hosts.len == 0 or groups.len == 0 or firms.len > rest.len / hosts.len) return false;
    const access = take(f64, &rest, hosts.len * firms.len) orelse return false;
    const offers = take(Offer, &rest, count(data[3], data.len) orelse return false) orelse return false;
    if (rest.len != 0) return false;
    for (firms) |*f| f.changed = 0;
    for (hosts) |*h| h.changed = 0;
    for (groups) |*g| g.* = .{ .winner = -1, .queue = -1 };
    var queued: usize = 0;
    for (offers, 0..) |*o, i| {
        const h = count(o.host, hosts.len - 1) orelse return false;
        const k = count(o.group, groups.len - 1) orelse return false;
        o.settled = 0;
        const winner = groups[k].winner;
        if (o.net <= 0 or (winner >= 0 and offers[@intFromFloat(winner)].net >= o.net)) continue;
        var supplies: f64 = 0;
        for (o.prices, o.supplies) |p, n| supplies += p * n;
        o.reserve = 12 * o.run + supplies;
        if (!allocate(o, hosts[h].cash, firms, access[h * firms.len ..][0..firms.len])) continue;
        if (winner < 0) {
            groups[queued].queue = o.group;
            queued += 1;
        }
        groups[k].winner = @floatFromInt(i);
    }
    for (groups[0..queued]) |g| {
        const o = &offers[@intFromFloat(groups[@intFromFloat(g.queue)].winner)];
        const h: usize = @intFromFloat(o.host);
        if (allocate(o, hosts[h].cash, firms, access[h * firms.len ..][0..firms.len])) settle(o, &hosts[h], firms);
    }
    return true;
}

test "qualification includes local life support, occupancy and a paying buyer" {
    var data: [18]f64 = .{ 0, 4, 4, 3, 6000, 0, 0, 0, 0, 0, 1, 4, 0, 1, 0, 15, 1, 0 };
    try std.testing.expect(qualify(&data));
    try std.testing.expectEqual(1, data[17]);
    for ([_]usize{ 11, 12, 14, 15 }) |i| {
        const old = data[i];
        data[i] = if (old == 0) 1 else 0;
        try std.testing.expect(qualify(&data));
        try std.testing.expectEqual(0, data[17]);
        data[i] = old;
    }
    try std.testing.expect(!qualify(data[0..17]));
}

test "local preference, stable ties, losses, sanctions and remaining capacity at award" {
    // Five firms, one host, two planetary systems and three sites.
    var data: [4 + 5 * 13 + 3 + 2 * 2 + 5 + 3 * 25]f64 = @splat(0);
    data[0..4].* = .{ 5, 1, 2, 3 };
    for (0..5) |i| {
        const start = 4 + 13 * i;
        data[start] = if (i == 0) 400 else 200;
        data[start + 6] = 1;
        data[start + 8] = 1;
        data[start + 9] = 1;
    }
    data[4 + 13 + 7] = 1;
    data[69] = 100;
    data[76..81].* = .{ 1, 2, 0, 2, 2 };
    for (0..3) |i| {
        const start = 81 + 25 * i;
        data[start + 1] = if (i == 1) 1 else 0;
        data[start + 2] = if (i == 2) 2 else 1;
        data[start + 3] = 88;
        data[start + 4] = 1;
        data[start + 5] = 88;
        data[start + 6] = 1;
    }
    try std.testing.expect(fund(&data));
    try std.testing.expectEqual(0, data[81 + 24]);
    try std.testing.expectEqualSlices(f64, &.{ 3, 50, 4, 50, 0, 88, 1 }, data[131 + 18 ..]);
    try std.testing.expectEqualSlices(f64, &.{ 3, 37, 4, 37, 26, 88, 1 }, data[106 + 18 .. 131]);
    try std.testing.expectEqual(74, data[69]);
    try std.testing.expectEqual(113, data[4 + 13 * 3]);
    try std.testing.expectEqual(87, data[4 + 13 * 3 + 11]);
    try std.testing.expect(!fund(data[0 .. data.len - 1]));
    data[81] = 1;
    try std.testing.expect(!fund(&data));
}

test "public awards use actual invoices and do not overspend across systems" {
    var data: [4 + 3 + 4 + 50]f64 = @splat(0);
    data[0..5].* = .{ 0, 1, 2, 2, 151 };
    data[11..17].* = .{ 0, 0, 1, 80, 1, 81 };
    data[36..42].* = .{ 0, 1, 1, 60, 1, 59 };
    try std.testing.expect(fund(&data));
    try std.testing.expectEqual(70, data[4]);
    try std.testing.expectEqual(81, data[5]);
    try std.testing.expectEqual(1, data[35]);
    try std.testing.expectEqual(0, data[60]);
}
