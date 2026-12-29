const std = @import("std");
const skills = @import("migrationSkills.zig");

const Country = extern struct { capped: f64, limit: f64, workers: f64 };
const School = extern struct { wage: f64, lab: f64, allowance: f64, active: f64 };

// Resize first. The denominator of every country's appropriation includes
// the current workforce at all its sites, including those without seats.
pub fn fund(data: []f64) bool {
    if (data.len < 2 or !(data[1] > 0)) return false;
    if (!(data[0] >= 0 and data[0] <= @as(f64, @floatFromInt(data.len)) and @floor(data[0]) == data[0])) return false;
    const n: usize = @intFromFloat(data[0]);
    const r = skills.roster(data[2..], n) orelse return false;
    if (n > 0 and r.owners == 0) return false;
    const rest = data[2 + r.words ..];
    if (rest.len != 3 * r.owners + 4 * n) return false;
    const countries: []Country = @ptrCast(rest[0 .. 3 * r.owners]);
    const schools: []School = @ptrCast(rest[3 * r.owners ..]);
    for (countries) |*c| c.workers = 0;
    for (r.sites) |*s| {
        const force = s.workforce();
        if (force == 0) {
            s.changed = 1;
            s.academy = 0;
            continue;
        }
        if (s.academy == 0) s.initialize(force, false);
        s.resize(force, r.jobs);
        countries[@intFromFloat(s.owner)].workers += force;
    }
    for (r.sites, schools) |*s, *a| {
        if (s.academy == 0) continue;
        const c = countries[@intFromFloat(s.owner)];
        a.allowance = if (c.capped == 0) 0.005 * s.force else c.limit * 30 / data[1] * (s.force / c.workers);
        const target = @min(s.force * 0.035, a.allowance / @max(0.01, a.wage * 2));
        if (target > s.seats) {
            s.seats += @min(@floor(target) - s.seats, @ceil(s.seats * 0.03) + 1);
            s.changed = 1;
        }
        a.active = if (s.seats != 0 or a.lab != 0) 1 else 0;
    }
    return true;
}

test "open schools, distribute a single national ceiling and remove abandoned sites" {
    const width = 31;
    const country = 6 + 3 * width;
    const local = country + 3;
    var d: [local + 12]f64 = @splat(0);
    d[0..3].* = .{ 3, 365.2425, 1 };
    d[6] = 10000;
    d[6 + 2] = 1;
    d[6 + 15] = 10;
    d[6 + width] = 5000;
    d[6 + 2 * width] = 10000;
    d[6 + 2 * width + 3] = 1;
    d[6 + 2 * width + 16] = 1;
    d[country..local].* = .{ 1, 36524.25, 99 };
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(7200, d[country + 2]);
    try std.testing.expectEqual(2000, d[local + 2]);
    try std.testing.expectEqual(1000, d[local + 6]);
    try std.testing.expectEqual(71, d[6 + 23]);
    try std.testing.expectEqual(23, d[6 + 22]);
    try std.testing.expectEqual(44, d[6 + 24]);
    try std.testing.expectEqual(0, d[6 + width + 24]);
    try std.testing.expectEqual(0, d[6 + 2 * width + 16]);
    try std.testing.expect(!fund(d[0 .. d.len - 1]));
    d[2] = 0;
    try std.testing.expect(!fund(&d));
}

test "an unfunded laboratory remains active and only a missing cap uses the default" {
    const local = 6 + 31 + 3;
    var d: [local + 4]f64 = @splat(0);
    d[0..3].* = .{ 1, 365.2425, 1 };
    d[6] = 100;
    d[local + 1] = 1;
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(0.24, d[local + 2]);
    try std.testing.expectEqual(1, d[6 + 23]);
    d[local - 3] = 1;
    d[6 + 23] = 0;
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(0, d[local + 2]);
    try std.testing.expectEqual(1, d[local + 3]);
    try std.testing.expectEqual(0, d[6 + 23]);
}
