// The ordinary monthly market owns the recipe pairs and closing stocks until
// closeMarkets returns. Split those balances directly, before any TS posting.
// Header, Site and the packed local journals mirror sim/siteAllocation.ts.
const std = @import("std");
const economy = @import("economy.zig");
const Goods = [40]f64;

const Header = extern struct {
    sites: f64,
    minimum: f64,
    population: f64,
    rations: f64,
    food: f64,
    ready: f64,
    free: [5]f64,
    opening: Goods,
    power: Goods,
    capacity: Goods,
    unpaid: Goods,
    recovery_power: f64,
};

pub const Site = extern struct {
    population: f64,
    rations: f64,
    words: f64,
    reserves: [5]f64,
    stock: Goods,
    used: Goods,
    inputs: Goods,
    fraction: Goods,
    power: Goods,
    output: Goods,
    portion: Goods,
    target: Goods,
    plan: Goods,
    available: Goods,
    trend: Goods,
    forecast: Goods,
    unpaid: Goods,
};
const header = @sizeOf(Header) / 8;
const width = @sizeOf(Site) / 8;

fn index(n: f64, limit: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(limit)) and @floor(n) == n)) return null;
    return @intFromFloat(n);
}

pub fn stores(data: []const f64, count: usize) ?[]const Site {
    if (data.len < header or count > (data.len - header) / width) return null;
    const h: *const Header = @ptrCast(data.ptr);
    if (h.ready != 1 or h.sites != @as(f64, @floatFromInt(count))) return null;
    return @ptrCast(data[header..][0 .. count * width]);
}

pub fn journalWords(data: []const f64, count: usize) ?[]const f64 {
    _ = stores(data, count) orelse return null;
    return data[header + count * width ..];
}

pub fn siteRow(data: []const f64, site: usize) ?*const Site {
    if (data.len < header) return null;
    const h: *const Header = @ptrCast(data.ptr);
    if (h.ready != 1 or site >= (index(h.sites, (data.len - header) / width) orelse return null)) return null;
    const s: *const Site = @ptrCast(data[header + site * width ..].ptr);
    return s;
}

// Learning sees local production, including the emergency oxygen lot.
// Daily production (items 0..4) stays on the original meters in TS.
pub fn made(data: []const f64, site: usize) ?*const Goods {
    const s = siteRow(data, site) orelse return null;
    return &s.output;
}

const Journal = struct {
    rest: []f64,

    fn post(j: *Journal, out: usize, item: usize, units: f64) bool {
        if (!(units > 0)) return true;
        if (j.rest.len < 3) return false;
        j.rest[0] = @floatFromInt(out);
        j.rest[1] = @floatFromInt(item);
        j.rest[2] = units;
        j.rest = j.rest[3..];
        return true;
    }

    fn recipe(j: *Journal, s: *Site, h: *const Header, out: usize, volume: f64, share: f64, pairs: []const economy.Pair) bool {
        if (!(volume > 0)) return true;
        const part = if (h.capacity[out] != 0) s.fraction[out] else share;
        if (part == 0) return true;
        for (pairs) |pair| {
            const item = index(pair.key, out - 1) orelse return false;
            const ratio = if (item == 2 and out >= 15 and h.power[out] != 0) s.power[out] / h.power[out] else 1;
            const units = pair.value * volume * part * ratio;
            if (units > 0) {
                if (!j.post(out, item, units)) return false;
                s.inputs[item] += units;
            }
        }
        return true;
    }
};

pub fn run(region: *economy.Region, data: []f64, entries: []const economy.Pair, first_pair: usize) bool {
    if (data.len < header) return false;
    const h: *Header = @ptrCast(data.ptr);
    h.ready = 0;
    const count = index(h.sites, (data.len - header) / width) orelse return false;
    const food = index(h.food, 39) orelse return false;
    if (count == 0 or h.sites != region.dock_count or !(h.population > 0)) return false;
    const sites: []Site = @ptrCast(data[header..][0 .. count * width]);
    var journal = Journal{ .rest = data[header + count * width ..] };

    var ordinary: [5]f64 = undefined;
    var emergency: [5]f64 = undefined;
    for (0..5) |i| {
        const draw = @max(0, h.opening[i] - region.stock[i]);
        ordinary[i] = if (h.free[i] != 0) @min(1, draw / h.free[i]) else 0;
        emergency[i] = if (draw > h.free[i] and h.opening[i] > h.free[i]) (draw - h.free[i]) / (h.opening[i] - h.free[i]) else 0;
    }

    // Validate once, then reuse these slices for every actual producer.
    var recipes: [40][]const economy.Pair = undefined;
    var cursor = first_pair;
    var output = region.made;
    output[5] += region.emergency_made;
    var pool: Goods = undefined;
    var used: Goods = undefined;
    for (5..40) |i| {
        const end = index(region.recipe_end[i], entries.len) orelse return false;
        if (end < cursor) return false;
        recipes[i] = entries[cursor..end];
        cursor = end;
        pool[i] = h.opening[i] + output[i];
        used[i] = @max(0, region.used[i] - (if (i == food) h.rations else 0));
    }
    const docks = index(region.dock_start, entries.len) orelse return false;
    if (docks < cursor) return false;
    const oxygen = entries[cursor..docks];

    for (sites) |*s| {
        const start = journal.rest.len;
        const share = s.population / h.population;
        for (0..5) |i| {
            if (!journal.post(1, i, s.inputs[i])) return false;
            const exposed = @max(0, s.stock[i] - s.reserves[i] * h.minimum);
            const drawn = ordinary[i] * exposed + emergency[i] * (s.stock[i] - exposed);
            s.stock[i] = @max(0, s.stock[i] - drawn);
            s.used[i] += drawn;
            s.output[i] = 0;
        }
        @memset(s.inputs[5..], 0);
        const recovered = h.recovery_power * (if (h.capacity[5] != 0) s.fraction[5] else share);
        if (recovered > 0) {
            if (!journal.post(5, 2, recovered)) return false;
            s.inputs[2] += recovered;
        }
        for (0..40) |i| {
            s.trend[i] = region.demand.trend[i] * share;
            s.forecast[i] = region.demand.estimate[i] * share;
            s.unpaid[i] = h.unpaid[i] * share;
            if (i < 5) continue;
            if (!journal.recipe(s, h, i, region.made[i], share, recipes[i])) return false;
            const fraction = s.fraction[i];
            const amount = output[i] * fraction;
            const portion = if (pool[i] > 0) (s.stock[i] + amount) / pool[i] else share;
            s.stock[i] = region.stock[i] * portion;
            s.output[i] = amount;
            s.used[i] = used[i] * portion + (if (i == food) s.rations else 0);
            s.portion[i] = portion;
            s.target[i] = region.demand.target[i] * share;
            s.plan[i] = region.plan[i] * fraction;
            s.available[i] = region.available[i] * fraction;
        }
        // Emergency oxygen and purchased fertilizer are separate postings
        // after every ordinary recipe, in the same order as finishProduction.
        if (!journal.recipe(s, h, 5, region.emergency_made, share, oxygen)) return false;
        const fertilizer = region.purchased[20] * share;
        if (fertilizer > 0) {
            if (!journal.post(3, 20, fertilizer)) return false;
            s.inputs[20] += fertilizer;
        }
        s.words = @floatFromInt(start - journal.rest.len);
    }
    h.ready = 1;
    return true;
}

test "allocate journal in meter, production, emergency oxygen and fertilizer order at each actual site" {
    try std.testing.expectEqual(172, header);
    try std.testing.expectEqual(528, width);
    const first = header + 2 * width;
    var rows: [first + 24]f64 = @splat(0);
    const h: *Header = @ptrCast(&rows);
    h.sites = 2;
    h.population = 4;
    h.minimum = 0.5;
    h.food = 31;
    h.rations = 3;
    h.opening[0] = 14;
    h.free[0] = 8;
    h.opening[15] = 8;
    h.capacity[15] = 4;
    h.power[15] = 0.8;
    h.capacity[5] = 2;
    h.recovery_power = 4;
    const sites: []Site = @ptrCast(rows[header..first]);
    sites[0].population = 1;
    sites[1].population = 3;
    sites[0].inputs[1] = 3;
    sites[0].reserves[0] = 8;
    sites[0].stock[0] = 12;
    sites[1].reserves[0] = 4;
    sites[1].stock[0] = 2;
    sites[0].stock[15] = 8;
    sites[0].fraction[5] = 1;
    sites[1].fraction[15] = 1;
    sites[1].power[15] = 1;
    sites[1].rations = 3;
    var r = std.mem.zeroes(economy.Region);
    r.stock[0] = 3;
    r.stock[15] = 3;
    r.made[5] = 2;
    r.made[15] = 4;
    r.used[31] = 7;
    r.emergency_made = 1;
    r.purchased[20] = 8;
    const pairs = [_]economy.Pair{
        .{ .key = 99, .value = 99 }, // A preceding market's final pair.
        .{ .key = 0, .value = 3 },
        .{ .key = 2, .value = 2 },
        .{ .key = 7, .value = 3 },
        .{ .key = 0, .value = 2 },
    };
    @memset(r.recipe_end[5..15], 2);
    @memset(r.recipe_end[15..], 4);
    r.dock_start = 5;
    r.dock_count = 2;
    try std.testing.expect(run(&r, &rows, &pairs, 1));
    try std.testing.expectEqualSlices(f64, &.{ 1, 1, 3, 5, 2, 4, 5, 0, 6, 5, 0, 2, 3, 20, 2, 15, 2, 10, 15, 7, 12, 3, 20, 6 }, rows[first..]);
    try std.testing.expectEqual(2.0, sites[0].stock[0]);
    try std.testing.expectEqual(1.0, sites[1].stock[0]);
    try std.testing.expectEqual(2.0, sites[0].stock[15]);
    try std.testing.expectEqual(1.0, sites[1].stock[15]);
    try std.testing.expectEqual(1.0, sites[0].used[31]);
    try std.testing.expectEqual(6.0, sites[1].used[31]);
    try std.testing.expectEqual(4.0, sites[0].inputs[2]);
    try std.testing.expectEqual(10.0, sites[1].inputs[2]);
    try std.testing.expectEqual(3.0, made(&rows, 0).?[5]);
    try std.testing.expectEqual(4.0, made(&rows, 1).?[15]);
    try std.testing.expect(made(&rows, 2) == null);
    try std.testing.expect(!run(&r, rows[0 .. rows.len - 1], &pairs, 1));
    try std.testing.expect(made(&rows, 0) == null);
    try std.testing.expect(!run(&r, &rows, &pairs, 3));
}
