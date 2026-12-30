const std = @import("std");
const rules = @import("rules.zig");

fn size(x: f64, max: usize) ?usize {
    if (x >= 0 and x <= @as(f64, @floatFromInt(max)) and @floor(x) == x) return @intFromFloat(x);
    return null;
}

fn unit(v: f64) f64 {
    return std.math.clamp(v, 0, 1);
}

const Item = extern struct {
    base: f64,
    unmet: f64,
    previous: f64,
    capacity: f64,
    imports: f64,
    made: f64,
    demand: f64,
    dependency: f64,
    adjustment: f64,
};

pub fn duties(data: []f64) bool {
    var rest = data;
    while (rest.len > 0) {
        if (rest.len < 6) return false;
        const h = rest[0..6];
        rest = rest[6..];
        const n = size(h[0], rest.len / 9) orelse return false;
        const items: []Item = @ptrCast(rest[0 .. n * 9]);
        rest = rest[n * 9 ..];
        const periods = size(h[1], rest.len / (2 + 3 * n)) orelse return false;
        if (periods == 0 or n == 0) return false;
        h[3] = 0;
        h[4] = 0;
        for (items) |*v| {
            v.capacity = 0;
            v.imports = 0;
            v.made = 0;
            v.demand = 0;
        }
        for (0..periods) |_| {
            h[3] += rest[0];
            h[4] += rest[1];
            rest = rest[2..];
            for (items, 0..) |*v, i| {
                v.imports += rest[i];
                v.made += rest[n + i];
                v.demand += rest[2 * n + i];
            }
            rest = rest[3 * n ..];
        }
        const sites = size(h[2], rest.len / n) orelse return false;
        for (0..sites) |_| {
            for (items, 0..) |*v, i| v.capacity += rest[i];
            rest = rest[n..];
        }
        for (items) |*v| {
            v.dependency = if (v.imports > 0) v.imports / (v.imports + v.made) else 0;
            v.demand /= h[1];
            v.adjustment = rules.duty(.{
                .balance = h[3],
                .gdp = h[4],
                .dependency = v.dependency,
                .demand = v.demand,
                .imports = v.imports / h[1],
                .made = v.made / h[1],
                .capacity = v.capacity,
                .base = v.base,
                .unmet = v.unmet,
                .previous = v.previous,
                .limit = h[5],
            })[0];
        }
    }
    return true;
}

const Market = extern struct {
    dependency: f64,
    jobs: f64,
    cuts: f64,
    demand: f64,
    stock: f64,
    target: f64,
    capacity: f64,
    tradable: f64,
    weight: f64,
    quotes: f64,
    costs: f64,
    export_weight: f64,
    export_cost: f64,
    export_price: f64,
    bids: f64,

    fn add(a: *Market, r: *const [17]f64, world: []f64, exporting: bool) void {
        const demand = @max(r[0], r[1], r[2]);
        a.demand += demand;
        a.stock += r[3];
        a.target += r[4];
        a.bids += demand * r[5];
        if (r[6] != 0) return;
        if (r[7] != 0) {
            const withdrawn = if (r[8] != 0) 1 else unit(1 - @min(r[9], r[10] / r[7]));
            const unpaid = if (r[11] != 0) unit(r[12] / r[11]) else 0;
            a.jobs += r[7];
            a.cuts += r[7] * unit(0.65 * withdrawn + 0.2 * unit(r[13] / 6) + 0.15 * unpaid);
        }
        const room = r[14];
        if (!(room > 0) or r[8] != 0) return;
        a.capacity += room;
        const weight = 0.75 * r[15] + 0.25 * room;
        const value = r[16] * weight;
        const quote = r[5] * weight;
        a.weight += weight;
        a.costs += value;
        a.quotes += quote;
        if (exporting) {
            a.tradable += room;
            a.export_weight += weight;
            a.export_cost += value;
            a.export_price += quote;
            world[1] += weight;
            world[2] += value;
            world[3] += quote;
        }
    }

    fn relative(home: f64, foreign: f64) f64 {
        if (!(foreign > 0)) return 0.5;
        const ratio = home / foreign;
        return 1 / (1 + ratio * ratio);
    }

    fn finish(a: *Market, world: []const f64, unemployment: f64) void {
        const room = a.capacity;
        const gap = if (a.demand > 0) unit(1 - room / a.demand) else 0;
        const stock_gap = if (a.target != 0) unit(1 - a.stock / a.target) else 0;
        const pressure = if (a.jobs != 0) unit(a.cuts / a.jobs) else 0;
        const spare = if (room > 0) unit(1 - a.demand / room) else 0;
        const need = unit(0.65 * gap + 0.2 * stock_gap + 0.15 * a.dependency);
        const price = if (a.weight != 0) a.quotes / a.weight else if (a.demand != 0) a.bids / a.demand else world[0];
        const cost = if (a.weight != 0) a.costs / a.weight else price;
        const foreign = world[1] - a.export_weight;
        const price_ref = if (foreign > 0) (world[3] - a.export_price) / foreign else world[0];
        const cost_ref = if (foreign > 0) (world[2] - a.export_cost) / foreign else world[0];
        const advantage = 0.45 * relative(price, price_ref) + 0.55 * relative(cost, cost_ref);
        const competitive = if (room != 0) unit(advantage * (0.45 + 0.55 * spare) * (1 - stock_gap) * a.tradable / room) else 0;
        const protect = room != 0 and a.jobs != 0 and (pressure >= 0.15 or unemployment >= 0.08) and
            (advantage < 0.47 or a.dependency > 0.15) and gap < 0.35 and stock_gap < 0.65;
        const result: *[15]f64 = @ptrCast(a);
        result[0..7].* = .{ competitive, if (protect) 1 else 0, need, pressure, spare, price, cost };
    }
};

// Add national and international price observations in site order. The
// foreign benchmark excludes the exporting country's own contribution.
pub fn profiles(data: []f64) bool {
    if (data.len < 2) return false;
    const goods = size(data[0], (data.len - 2) / 4) orelse return false;
    const global = data[2..][0 .. 4 * goods];
    const width = 2 + 15 * goods;
    const count = size(data[1], (data.len - 2 - global.len) / width) orelse return false;
    if (count == 0) return false;
    const nations = data[2 + global.len ..][0 .. count * width];
    var rest = data[2 + global.len + nations.len ..];
    while (rest.len > 0) {
        if (rest.len < 5) return false;
        const index = size(rest[0], count - 1) orelse return false;
        const row = nations[index * width ..][0..width];
        row[0] += rest[1];
        row[1] += rest[2];
        const exporting = rest[3] != 0;
        const active = rest[4] != 0;
        rest = rest[5..];
        if (!active) continue;
        if (rest.len < goods * 17) return false;
        const items: []Market = @ptrCast(row[2..]);
        for (items, 0..) |*m, i| {
            m.add(rest[0..17], global[i * 4 ..][0..4], exporting);
            rest = rest[17..];
        }
    }
    for (0..count) |index| {
        const row = nations[index * width ..][0..width];
        row[0] = if (row[0] != 0) unit(row[1] / row[0]) else 0;
        const items: []Market = @ptrCast(row[2..]);
        for (items, 0..) |*m, i| m.finish(global[i * 4 ..][0..4], row[0]);
    }
    return true;
}

const Nation = extern struct {
    trade: f64,
    autonomy: f64,
    gdp: f64,
    balance: f64,
    unemployment: f64,
    turnover: f64,
    coverage: f64,
    dependent: f64,
    partner: f64,
};

const Pact = extern struct {
    a: f64,
    b: f64,
    trust: f64,
    subject: f64,
    prior: f64,
    since: f64,
    wait: f64,
    rank: f64,
    level: f64,
    reason: f64,
    periods: f64,
    restraint: f64,
    weight: f64,
    changed: f64,

    fn set(p: *Pact, level: f64, reason: f64) void {
        p.level = level;
        p.reason = reason;
    }

    fn review(p: *Pact, day: f64, a: *const Nation, b: *const Nation, left: []const f64, right: []const f64, bought: f64, sold: f64) void {
        const level = p.prior;
        const trust = p.trust;
        const stress = @max(left[0], right[0]);
        const benefit = @min(left[3], right[3]);
        const integration = @min(left[2], right[2]);
        const volume = bought + sold;
        const exposure = volume / @max(1e-12, a.gdp, b.gdp);
        const mutual = @min(bought, sold) / @max(volume, 1e-12);
        const dependent = a.dependent != 0 or b.dependent != 0;
        const age = day - p.since;
        p.periods = @min(a.coverage, b.coverage);
        p.restraint = if (p.periods >= 6 and a.gdp > 0 and b.gdp > 0)
            0.3 * @min(1, exposure / 0.03, mutual / 0.2, integration / 0.15)
        else
            0;
        p.weight = (if (level == 3) @as(f64, 2) else 0) + integration;
        if (p.subject != 0) p.set(0, 1) else if (trust < 15) p.set(0, 2) else if (volume == 0) p.set(0, 3) else if (stress >= 8) p.set(0, 4) else if (level != 0 and stress >= 4) p.set(@min(1, level), 5) else if (level != 0 and (trust < 35 or benefit < 10)) p.set(0, 6) else if (level >= 2 and (trust < 60 or benefit < 26 or mutual < 0.08)) p.set(1, 7) else if (level == 3 and (trust < 80 or integration < 0.19 or benefit < 37 or dependent)) p.set(2, 8) else if (level == 0) {
            if (p.periods < 6) p.set(0, 9) else if (day < p.wait) p.set(0, 10) else if (trust < 45) p.set(0, 11) else if (benefit < 25 or stress >= 4) p.set(0, 12) else if (left[4] < 0 or right[4] < 0) p.set(0, 13) else p.set(1, 14);
        } else if (level == 1 and age >= 720 and p.periods == 12 and trust >= 70 and benefit >= 41 and integration >= 0.1 and mutual >= 0.24 and stress == 0)
            p.set(2, 15)
        else if (level == 2 and age >= 1440 and trust >= 90 and benefit >= 48 and integration >= 0.3 and exposure >= 0.02 and mutual >= 0.35 and stress == 0 and !dependent)
            p.set(3, 16)
        else
            p.set(level, 0);
        if (p.level < level) p.wait = day + 720;
    }

    fn priority(data: []const f64, x: f64, y: f64) bool {
        const a: *const Pact = @ptrCast(&data[@as(usize, @intFromFloat(x))]);
        const b: *const Pact = @ptrCast(&data[@as(usize, @intFromFloat(y))]);
        if (a.weight == b.weight) return a.rank < b.rank;
        return a.weight > b.weight;
    }
};

fn sum(row: []const f64) f64 {
    var value: f64 = 0;
    for (row) |v| value += v;
    return value;
}

fn position(a: *const Nation, local: []const f64, other: []const f64, side: []f64, exports: []const f64, bought: f64, sold: f64) void {
    const volume = bought + sold;
    const scale = @max(volume, 1e-12);
    const balance = sold - bought;
    const share = volume / @max(a.turnover, 1e-12);
    const deficit = @max(0, -balance) / scale;
    const stressed = deficit > 0.24 and -balance > @max(0, a.gdp) * 0.005 and a.balance < 0;
    const stress = if (stressed) side[0] + 1 else @max(0, side[0] - 1);
    side[0..3].* = .{ stress, balance, share };
    var relief: f64 = 0;
    var exposure: f64 = 0;
    var access: f64 = 0;
    var priority: [6]f64 = @splat(-1);
    @memset(side[4..10], -1);
    for (exports, 0..) |out, i| {
        const incoming = side[10 + i];
        const need = local[3 * i];
        const advantage = local[3 * i + 1];
        const shield = local[3 * i + 2] != 0 or (stress >= 4 and advantage > 0.45 and need < 0.5);
        side[10 + exports.len + i] = if (shield) 1 else 0;
        if (shield) exposure += incoming else if (incoming > 0 and (need > 0.2 or other[3 * i + 1] > advantage)) {
            // Retain the top six, preserving item order for equal benefits.
            var weight = incoming * (0.2 + need);
            var id: f64 = @floatFromInt(i);
            for (&priority, 0..) |*prev, k| {
                if (weight < prev.* or (weight == prev.* and id >= side[4 + k])) continue;
                std.mem.swap(f64, prev, &weight);
                std.mem.swap(f64, &side[4 + k], &id);
            }
        }
        relief += incoming * need;
        access += out * (advantage + other[3 * i]) / 2;
    }
    const benefit = 20 + a.trade * 0.27 - a.autonomy * 0.12 + 36 * (access + relief) / scale +
        15 * share - 30 * exposure / scale - 35 * a.unemployment - 24 * deficit - 3 * @min(6, stress);
    // JavaScript rounds negative half ties toward positive infinity.
    side[3] = if (benefit >= -0.5 and benefit < 0) -0.0 else if (benefit - @floor(benefit) >= 0.5) @floor(benefit) + 1 else @floor(benefit);
}

pub fn negotiate(data: []f64) bool {
    if (data.len < 4) return false;
    const day = data[0];
    const goods = size(data[1], data.len / 3) orelse return false;
    const width = 9 + 3 * goods;
    const count = size(data[2], (data.len - 4) / width) orelse return false;
    if (count == 0) return false;
    const nations = data[4..][0 .. width * count];
    const side_width = 10 + 2 * goods;
    const stride = 14 + 2 * side_width;
    const rest = data[4 + nations.len ..];
    const n = size(data[3], rest.len / (stride + 1)) orelse return false;
    if (rest.len != n * (stride + 1)) return false;
    const pairs = rest[0 .. n * stride];
    const candidates = rest[n * stride ..];
    var unions: usize = 0;
    for (0..n) |i| {
        const row = pairs[i * stride ..][0..stride];
        const p: *Pact = @ptrCast(row.ptr);
        const x = size(p.a, count - 1) orelse return false;
        const y = size(p.b, count - 1) orelse return false;
        const local = nations[x * width ..][0..width];
        const other = nations[y * width ..][0..width];
        const a: *const Nation = @ptrCast(local.ptr);
        const b: *const Nation = @ptrCast(other.ptr);
        const left = row[14..][0..side_width];
        const right = row[14 + side_width ..];
        const imports = left[10..][0..goods];
        const exports = right[10..][0..goods];
        const bought = sum(imports);
        const sold = sum(exports);
        if (bought + sold == 0 and p.prior == 0 and p.wait <= day) {
            p.level = -1;
            continue;
        }
        position(a, local[9..], other[9..], left, exports, bought, sold);
        position(b, other[9..], local[9..], right, imports, sold, bought);
        p.review(day, a, b, left, right, bought, sold);
        if (p.level == 3) {
            candidates[unions] = @floatFromInt(i * stride);
            unions += 1;
        }
    }
    std.mem.sort(f64, candidates[0..unions], @as([]const f64, pairs), Pact.priority);
    for (candidates[0..unions]) |offset| {
        const p: *Pact = @ptrCast(&pairs[@as(usize, @intFromFloat(offset))]);
        const a: *Nation = @ptrCast(&nations[@as(usize, @intFromFloat(p.a)) * width]);
        const b: *Nation = @ptrCast(&nations[@as(usize, @intFromFloat(p.b)) * width]);
        if (a.partner >= 0 or b.partner >= 0) p.set(2, 17) else {
            a.partner = p.b;
            b.partner = p.a;
        }
    }
    for (0..n) |i| {
        const row = pairs[i * stride ..][0..stride];
        const p: *Pact = @ptrCast(row.ptr);
        if (p.level < 0) continue;
        const a: *const Nation = @ptrCast(&nations[@as(usize, @intFromFloat(p.a)) * width]);
        const b: *const Nation = @ptrCast(&nations[@as(usize, @intFromFloat(p.b)) * width]);
        if (p.level < 3 and p.level != 0 and (a.partner >= 0 or b.partner >= 0)) p.set(0, 18);
        const reopen = p.level == 1 and p.prior == 1 and @max(row[14], row[14 + side_width]) == 4;
        p.changed = if (p.level != p.prior or reopen) 1 else 0;
        if (p.changed != 0) p.since = day;
    }
    return true;
}

test "reject incomplete quarterly ledgers" {
    var empty: [8]f64 = @splat(0);
    try std.testing.expect(!duties(&empty));
    try std.testing.expect(!profiles(&empty));
    try std.testing.expect(!negotiate(&empty));
}

test "a late priority does not reverse earlier ties for the last preference" {
    const nation: Nation = .{ .trade = 70, .autonomy = 10, .gdp = 100, .balance = 0, .unemployment = 0, .turnover = 8, .coverage = 12, .dependent = 0, .partner = -1 };
    var local: [21]f64 = @splat(0);
    var side: [24]f64 = @splat(0);
    for (0..7) |i| {
        local[i * 3] = 0.5;
        side[10 + i] = 1;
    }
    side[16] = 2;
    position(&nation, &local, &local, &side, &.{ 0, 0, 0, 0, 0, 0, 0 }, 8, 0);
    try std.testing.expectEqualSlices(f64, &.{ 6, 0, 1, 2, 3, 4 }, side[4..10]);
}

test "duties use total imports and per-period demand" {
    var data = [_]f64{ 1, 2, 2, 0, 0, 0.55, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, -10, 100, 20, 10, 30, -10, 100, 20, 10, 30, 40, 10 };
    try std.testing.expect(duties(&data));
    try std.testing.expectEqual(50, data[9]);
    try std.testing.expectEqual(30, data[12]);
    try std.testing.expectEqual(@as(f64, 2) / 3, data[13]);
    try std.testing.expectEqual(0.03, data[14]);
}
