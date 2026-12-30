const std = @import("std");
const policies = @import("policies.zig");
fn index(x: f64, n: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(n))) or @floor(x) != x) return null;
    return @intFromFloat(x);
}
fn take(comptime T: type, rest: *[]f64, amount: f64) ?[]T {
    const stride = @sizeOf(T) / 8;
    const n = index(amount, 1 + rest.len / stride) orelse return null;
    const rows: []T = @ptrCast(rest.*[0 .. n * stride]);
    rest.* = rest.*[n * stride ..];
    return rows;
}
const Values = extern struct {
    trade: f64,
    military: f64,
    autonomy: f64,
    expansion: f64,
    fn stance(v: Values) f64 {
        if (v.trade >= 77) return 0;
        if (v.military >= 76) return 4;
        if (v.autonomy >= 75) return 3;
        if (v.expansion >= 70) return 5;
        return if (v.trade >= 50) 1 else 2;
    }
};
pub fn standard(rate: f64, item: usize) f64 {
    const strategic = item >= 34 or item == 13 or item == 21 or item == 26;
    const factor: f64 = if (item < 15) 0.55 else if (strategic) 1.55 else 1.1;
    return @round(100 * @min(0.55, rate * factor)) / 100;
}
const Country = extern struct {
    values: Values,
    policy: f64,
    welfare: f64,
    init: f64,
    since: f64,
    pressure: f64,
    reviews: f64,
    turnover: f64,
    coverage: f64,
    duty_words: f64,
};
const Flow = extern struct { buyer: f64, seller: f64, slot: f64, value: f64 };
// Each country's product table uses the same mandate. Accumulate all
// bilateral turnover in observation order, including non-member suppliers.
pub fn review(data: []f64) bool {
    if (data.len < 12) return false;
    const day = data[0];
    const rates = data[6..12];
    var rest = data[12..];
    const states = take(Country, &rest, data[3]) orelse return false;
    const totals = take(f64, &rest, data[4]) orelse return false;
    @memset(totals, 0);
    data[5] = if (day > data[1] and day != data[2]) 1 else 0;
    for (states) |*s| {
        if (s.policy < 0) s.policy = s.values.stance();
        const rate = rates[index(s.policy, 6) orelse return false];
        if (s.init != 0) {
            s.since = day;
            s.pressure = s.welfare;
            s.reviews = 0;
        }
        s.turnover = 0;
        s.coverage = 0;
        if (s.duty_words == 0) continue;
        const block = take(f64, &rest, s.duty_words) orelse return false;
        if (block.len < 6) return false;
        const items = index(block[0], 1 + (block.len - 6) / 9) orelse return false;
        for (0..items) |i| block[6 + 9 * i] = standard(rate, i);
        if (!policies.duties(block)) return false;
    }
    if (rest.len % 4 != 0) return false;
    if (data[5] == 0) return true;
    const flows: []Flow = @ptrCast(rest);
    for (flows) |flow| {
        const buyer = &states[index(flow.buyer, states.len) orelse return false];
        if (flow.slot < 0) {
            buyer.coverage += 1;
            continue;
        }
        totals[index(flow.slot, totals.len) orelse return false] += flow.value;
        buyer.turnover += flow.value;
        if (flow.seller >= 0) states[index(flow.seller, states.len) orelse return false].turnover += flow.value;
    }
    return true;
}
pub fn calendar(data: []f64) bool {
    if (data.len == 0) return false;
    for (data[1..]) |*serial| serial.* = 1 + @rem(data[0] + (serial.*) * 11, 29);
    return true;
}
const Cabinet = extern struct {
    serial: f64,
    hearing: f64,
    war: f64,
    values: Values,
    policy: f64,
    welfare: f64,
    since: f64,
    candidate: f64,
    reviews: f64,
    pressure: f64,
    capital: f64,
    measures: f64,
    goods: f64,
    closing: f64,
    announce: f64,
    reset: f64,
    fn decide(c: *Cabinet, day: f64) void {
        c.pressure += 0.45 * (c.welfare - c.pressure);
        const limit: f64 = if (c.policy == 0) 0.78 else 0.52;
        const next: f64 = if (c.war != 0) 4 else if (c.pressure < limit) 0 else c.values.stance();
        if (next != c.policy) {
            c.reviews = if (next == c.candidate) c.reviews + 1 else 1;
            c.candidate = next;
            if (c.war == 0 and (c.reviews < 2 or day - c.since < 360)) return;
            if (c.policy >= 0 and c.capital != 0) c.announce = 1;
            c.since = day;
            c.policy = next;
        }
        c.reviews = 0;
        c.candidate = -1;
        c.reset = 1;
    }
};
const Measure = extern struct { until: f64, reapply: f64, expired: f64, announce: f64, remove: f64 };
const Evidence = extern struct {
    capacity: f64,
    demand: f64,
    prior: f64,
    rate: f64,
    until: f64,
    reapply: f64,
    baseline: f64,
    recent: f64,
    before: f64,
    now: f64,
    duration: f64,
    points: f64,
    observations: [12][3]f64,
    fn consider(e: *Evidence, day: f64, serial: f64, item: usize) void {
        if (!(e.capacity > 0 and e.demand > 0)) return;
        var early: [3]f64 = @splat(0);
        var late: [3]f64 = @splat(0);
        for (e.observations, 0..) |sample, j| {
            const total = if (j < 9) &early else &late;
            for (sample, 0..) |v, i| total[i] += v;
        }
        if (!(late[0] > 0)) return;
        e.baseline = early[0] / 9;
        e.recent = late[0] / 3;
        e.before = early[1] / 9;
        e.now = late[1] / 3;
        const use_before = early[2] / 9;
        const use_now = late[2] / 3;
        const demand = @max(e.demand, use_now);
        const surge = e.recent - e.baseline;
        if (!(e.recent >= 1.5 * e.baseline and surge >= 0.1 * demand)) return;
        const expected = if (use_before > 0) e.before * @min(1, use_now / use_before) else e.before;
        const injury = expected - e.now;
        if (!(injury >= 0.1 * expected and injury >= 0.05 * demand)) return;
        const spare = e.capacity - @max(e.now, demand - e.recent);
        if (!(spare >= 0.25 * surge)) return;
        e.points = @min(12, @max(1, @round(30 * @min(surge, injury, spare) / demand)));
        const phase = serial * 37 + @as(f64, @floatFromInt(item)) * 13 + @floor(day / 90) * 7;
        e.duration = 135 + @rem(phase, 61) + e.points * 3;
        e.rate = e.points / 100;
        e.until = day + e.duration;
        e.reapply = e.until + (150 + @rem(phase * 17, 73));
    }
};

// Expiry and cooldown precede new hearings, including on the same day.
pub fn safeguards(data: []f64) bool {
    if (data.len == 0) return false;
    const day = data[0];
    var rest = data[1..];
    while (rest.len > 0) {
        const c = &(take(Cabinet, &rest, 1) orelse return false)[0];
        const measures = take(Measure, &rest, c.measures) orelse return false;
        c.announce = 0;
        c.reset = 0;
        for (measures) |*m| {
            m.announce = if (day >= m.until and m.expired == 0) 1 else 0;
            m.remove = if (day >= m.until and day >= m.reapply) 1 else 0;
        }
        if (c.hearing != 0) c.decide(day);
        if (c.goods == 0) continue;
        const days = take(f64, &rest, 12) orelse return false;
        const items = take(Evidence, &rest, c.goods) orelse return false;
        var valid = c.hearing != 0 and day >= c.closing and day - c.closing < 30;
        for (days, 0..) |date, j| if (date != c.closing - 30 * @as(f64, @floatFromInt(11 - j))) {
            valid = false;
        };
        for (items, 0..) |*e, i| {
            e.rate = 0;
            if (!valid) continue;
            if (e.prior >= 0 and measures[index(e.prior, measures.len) orelse return false].remove == 0) continue;
            e.consider(day, c.serial, i);
        }
    }
    return true;
}

test "the opening mandate sets product rates and repeated suppliers share a basket" {
    // Two states, one product, one closing, one site and one bilateral slot.
    var data: [12 + 26 + 1 + 21 + 12]f64 = @splat(0);
    data[0..12].* = .{ 450, 0, 0, 2, 1, 0, 0.03, 0.08, 0.19, 0.27, 0.16, 0.1 };
    data[12..19].* = .{ 80, 95, 90, 80, -1, 0.75, 1 };
    data[24] = 21;
    data[25..32].* = .{ 70, 75, 80, 73, -1, 1, 1 };
    data[39..45].* = .{ 1, 1, 1, 0, 0, 0.55 };
    data[54..60].* = .{ -20, 100, 8, 8, 16, 24 };
    data[60..].* = .{ 0, -1, -1, 0, 0, 1, 0, 20, 0, 1, 0, 0.25 };
    try std.testing.expect(review(&data));
    try std.testing.expectEqual(0, data[16]);
    try std.testing.expectEqual(3, data[29]);
    try std.testing.expectEqual(0.75, data[20]);
    try std.testing.expectEqual(20.25, data[22]);
    try std.testing.expectEqual(1, data[23]);
    try std.testing.expectEqual(20.25, data[35]);
    try std.testing.expectEqual(20.25, data[38]);
    try std.testing.expectEqual(0.02, data[45]);
    try std.testing.expectEqual(0.5, data[52]);
    try std.testing.expect(!review(data[0..59]));
    data[62] = 1;
    try std.testing.expect(!review(&data));
}

test "scheduling is deterministic and war overrides cabinet tenure" {
    var dates = [_]f64{ 402, 0, 1 };
    try std.testing.expect(calendar(&dates));
    try std.testing.expectEqual(26, dates[1]);
    try std.testing.expectEqual(8, dates[2]);
    var data: [20]f64 = @splat(0);
    data[0..14].* = .{ 400, 1, 1, 0, 95, 20, 10, 10, 2, 1, 350, -1, 0, 1 };
    data[14] = 1;
    try std.testing.expect(safeguards(&data));
    try std.testing.expectEqual(2, data[8]);
    try std.testing.expectEqual(0, data[11]);
    try std.testing.expectEqual(1, data[12]);
    data[3] = 1;
    try std.testing.expect(safeguards(&data));
    try std.testing.expectEqual(4, data[8]);
    try std.testing.expectEqual(400, data[10]);
    try std.testing.expectEqual(1, data[18]);
}

test "expired measures must clear cooldown before a complete injury window is used" {
    var data: [20 + 5 + 12 + 48]f64 = @splat(0);
    data[0..3].* = .{ 451, 0, 1 };
    data[15..18].* = .{ 1, 1, 450 };
    data[20..23].* = .{ 450, 452, 0 };
    data[37..40].* = .{ 100, 100, 0 };
    for (0..12) |j| {
        data[25 + j] = 120 + 30 * @as(f64, @floatFromInt(j));
        const k = 49 + j * 3;
        data[k..][0..3].* = if (j < 9) .{ 10, 90, 100 } else .{ 60, 40, 100 };
    }
    try std.testing.expect(safeguards(&data));
    try std.testing.expectEqual(1, data[23]);
    try std.testing.expectEqual(0, data[40]);
    data[22] = 1;
    data[0] = 452;
    try std.testing.expect(safeguards(&data));
    try std.testing.expectEqual(0, data[23]);
    try std.testing.expectEqual(1, data[24]);
    try std.testing.expectEqual(0.12, data[40]);
    try std.testing.expectEqualSlices(f64, &.{ 10, 60, 90, 40 }, data[43..47]);
    data[25] = 119;
    try std.testing.expect(safeguards(&data));
    try std.testing.expectEqual(0, data[40]);
    try std.testing.expect(!safeguards(data[0 .. data.len - 1]));
}
