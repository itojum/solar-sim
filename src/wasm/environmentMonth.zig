const std = @import("std");
const sectors = 8;
pub const Ore = [8]f64;
const Field = extern struct { yearly: f64, years: f64 };
const Model = extern struct {
    count: f64,
    land: f64,
    past: f64,
    districts: f64,
    opening: f64,
    fields: [8]Field,
};
const Climate = extern struct {
    oxygen: f64,
    nitrogen: f64,
    water: f64,
    warming: f64,
    fn add(c: *Climate, q: f64, gravity: f64) void {
        if (q <= 0) return;
        const scale = gravity / 9.81;
        c.oxygen += q * 0.001 * scale * 1e-7;
        c.nitrogen += q * 0.002 * scale * 1e-7;
        c.water += q * 0.03;
        c.warming += q * 0.00003;
    }
    fn decay(c: *Climate, gravity: f64) void {
        const escape = @min(0.3, 0.00009 / @max(0.01, gravity));
        c.oxygen *= 1 - escape * 1.15;
        c.nitrogen *= 1 - escape;
        c.water *= 1 - escape * 1.6;
        c.warming *= 0.999;
    }
};
const Body = extern struct {
    earth: f64,
    radius: f64,
    gravity: f64,
    has_history: f64,
    seed: f64,
    climate: Climate,
    total: Ore,
    initial: Ore,
    local: [sectors]Ore,
    prior: [sectors]f64,

    fn survey(b: *const Body, m: *const Model, district: usize) Ore {
        const area = if (b.earth != 0) m.land else 4 * std.math.pi * b.radius * b.radius;
        var work: Ore = @splat(1);
        if (area == 0) return work;
        for (m.fields, 0..) |f, i| {
            const taken = b.initial[i] + sectors * b.local[district][i];
            const ratio = 1 + (taken * m.land) / (area * f.yearly * f.years);
            work[i] = 0.5 + (0.5 * ratio) / (1 + m.past / f.years);
        }
        return work;
    }
};
pub const Site = extern struct {
    body: f64,
    longitude: f64,
    plant: f64,
    deposit: f64,
    ring: f64,
    station: f64,
    colony: f64,
    abandoned: f64,
    blockade: f64,
    global: f64,
    release: f64,
    has_climate: f64,
    climate: Climate,
    output: Ore,
    sector: f64,
    record: f64,
    consumed: f64,
    publish: f64,
};
pub fn index(x: f64, limit: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(limit)) and @floor(x) == x)) return null;
    return @intFromFloat(x);
}
pub fn table(data: []f64) ?struct { model: *const Model, bodies: []Body, sites: []Site } {
    const head = @sizeOf(Model) / 8;
    const width = @sizeOf(Body) / 8;
    if (data.len < head) return null;
    const m: *const Model = @ptrCast(data.ptr);
    if (m.districts != sectors) return null;
    const n = index(m.count, (data.len - head) / width + 1) orelse return null;
    const split = head + n * width;
    if ((data.len - split) % (@sizeOf(Site) / 8) != 0) return null;
    return .{ .model = m, .bodies = @ptrCast(data[head..split]), .sites = @ptrCast(data[split..]) };
}

pub fn close(data: []f64) bool {
    if (data.len == 0) return true;
    const rows = table(data) orelse return false;
    const m = rows.model;
    const sites = rows.sites;
    const bodies = rows.bodies;
    const n = bodies.len;
    for (bodies) |*b| {
        b.seed = -1;
        b.prior = @splat(-1);
        if (m.opening != 0 and b.earth != 0) {
            for (m.fields, 0..) |f, i| b.total[i] = m.past * f.yearly;
        }
        if (b.has_history == 0) b.initial = b.total;
    }
    for (sites, 0..) |*s, j| {
        const b = &bodies[index(s.body, n) orelse return false];
        s.sector = -1;
        s.record = 0;
        s.consumed = 0;
        if (s.plant != 0 and s.deposit == 0 and s.ring == 0 and s.station == 0) {
            const lon = @rem(@rem(s.longitude + 180, 360) + 360, 360);
            s.sector = @floor(lon / (360.0 / sectors));
            const d = index(s.sector, sectors) orelse return false;
            if (s.abandoned == 0) {
                // Request one cumulative write-back per worked district.
                // The subsequent survey replaces this marker with a site index.
                if (b.prior[d] == -1) {
                    b.prior[d] = -2;
                    s.record = 1;
                }
                for (s.output, 0..) |quantity, i| {
                    b.total[i] += quantity;
                    b.local[d][i] += quantity;
                }
            }
        }
        if (s.global == 0 and s.has_climate == 0) continue;
        if (b.seed < 0) {
            b.seed = @floatFromInt(j);
            b.climate = s.climate;
        }
        if (s.global != 0 and s.abandoned == 0 and s.plant != 0 and s.blockade == 0) {
            s.consumed = 1;
            b.climate.add(s.release, b.gravity);
        }
    }
    for (bodies) |*b| if (b.seed >= 0) b.climate.decay(b.gravity);
    // Plants in the same sector see all of this month's output, including
    // extraction by later sites. An abandoned plant still gets the survey.
    for (sites, 0..) |*s, j| {
        const b = &bodies[@intFromFloat(s.body)];
        s.publish = if (b.seed >= 0 and s.ring == 0 and s.colony != 0) 1 else 0;
        if (s.sector < 0) continue;
        const d: usize = @intFromFloat(s.sector);
        if (b.prior[d] < 0) {
            b.prior[d] = @floatFromInt(j);
            s.output = b.survey(m, d);
        } else s.output = sites[@intFromFloat(b.prior[d])].output;
    }
    return true;
}

test "a shared survey includes current extraction but excludes abandoned and orbital production" {
    try std.testing.expectEqual(21 * 8, @sizeOf(Model));
    try std.testing.expectEqual(97 * 8, @sizeOf(Body));
    try std.testing.expectEqual(28 * 8, @sizeOf(Site));
    try std.testing.expect(close(&.{}));
    var data: [21 + 97 + 5 * 28]f64 = @splat(0);
    const m: *Model = @ptrCast(&data);
    m.count = 1;
    m.land = 1.49e8;
    m.past = 30;
    m.districts = 8;
    m.opening = 1;
    m.fields = @splat(.{ .yearly = 100, .years = 50 });
    const b: *Body = @ptrCast(&data[21]);
    b.earth = 1;
    const sites: []Site = @ptrCast(data[118..]);
    for (sites) |*s| {
        s.plant = 1;
        s.output[0] = 250;
    }
    sites[0].abandoned = 1;
    sites[0].longitude = -720;
    sites[1].longitude = 360;
    sites[2].longitude = 44.99;
    sites[3].longitude = 45;
    sites[4].ring = 1;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(3000, b.initial[0]);
    try std.testing.expectEqual(3750, b.total[0]);
    try std.testing.expectEqual(500, b.local[4][0]);
    try std.testing.expectEqual(1, sites[1].record);
    try std.testing.expectEqual(0, sites[2].record);
    try std.testing.expectEqual(250, b.local[5][0]);
    try std.testing.expectEqual(sites[0].output, sites[2].output);
    try std.testing.expect(sites[0].output[0] > sites[3].output[0]);
    try std.testing.expectEqual(-1, sites[4].sector);
    try std.testing.expect(!close(data[0 .. data.len - 1]));
    sites[2].body = 1;
    try std.testing.expect(!close(&data));
}
test "only the first local climate seeds a world; blockades preserve pending releases" {
    var data: [21 + 97 + 3 * 28]f64 = @splat(0);
    data[0] = 1;
    data[3] = 8;
    const b: *Body = @ptrCast(&data[21]);
    b.gravity = 9.81;
    const sites: []Site = @ptrCast(data[118..]);
    for (sites) |*s| {
        s.colony = 1;
        s.global = 1;
        s.plant = 1;
        s.release = 100;
    }
    sites[0].has_climate = 1;
    sites[0].climate.water = 30;
    sites[0].blockade = 1;
    sites[1].climate.water = 700;
    sites[2].abandoned = 1;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(0, sites[0].consumed);
    try std.testing.expectEqual(1, sites[1].consumed);
    try std.testing.expectEqual(1, sites[2].publish);
    try std.testing.expectEqual(33 * (1 - @as(f64, 0.00009) / 9.81 * 1.6), b.climate.water);
}
