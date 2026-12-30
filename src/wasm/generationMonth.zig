// Deaths use reverse roster order, surviving officials keep their places,
// appointments use country order. Each event carries the new role bonus.
const std = @import("std");
const social = @import("social.zig");
const Header = extern struct {
    state: f64,
    day: f64,
    year: f64,
    serial: f64,
    people: f64,
    countries: f64,
    roles: f64,
    width: f64,
    given: f64,
    family: f64,
    deaths: f64,
    births: f64,
    survivors: f64,
    geography: f64,
};
const Person = extern struct { country: f64, role: f64, born: f64, lifespan: f64 };
const Country = extern struct { merged: f64, sites: f64, names: f64, offset: f64, serial: f64 };
const Event = extern struct { index: f64, bonus: f64 };
fn number(n: usize) f64 {
    return @floatFromInt(n);
}
fn count(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= number(max) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
fn take(comptime T: type, rest: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    const words = width * (count(n, rest.len / width) orelse return null);
    const result: []T = @ptrCast(rest.*[0..words]);
    rest.* = rest.*[words..];
    return result;
}
pub fn close(data: []f64) bool {
    var rest = data;
    const h = &(take(Header, &rest, 1) orelse return false)[0];
    const people = take(Person, &rest, h.people) orelse return false;
    const countries = take(Country, &rest, h.countries) orelse return false;
    const width = count(h.width, data.len) orelse return false;
    const roles = count(h.roles, width) orelse return false;
    if (roles == 0 or (countries.len == 0 and people.len != 0)) return false;
    const bonuses = take(f64, &rest, h.width * h.countries) orelse return false;
    var geography = take(f64, &rest, h.geography) orelse return false;
    const deaths = take(Event, &rest, h.people) orelse return false;
    const survivors = take(f64, &rest, h.people) orelse return false;
    const births = take(Event, &rest, h.countries) orelse return false;
    // Pack the sampler's scratch space in the same ledger. No JS calls or
    // separate random stream between retirement and appointment.
    const scratch = rest;
    var end = 5 + 2 * people.len;
    if (scratch.len < end) return false;
    scratch[0..5].* = .{ h.state, h.people, h.day, h.year, h.roles };
    for (people, 0..) |p, i| scratch[5 + 2 * i ..][0..2].* = .{ p.born, p.lifespan };
    for (countries) |*c| {
        const sites = take(f64, &geography, c.sites) orelse return false;
        const names = take([2]f64, &geography, c.names) orelse return false;
        c.offset = -1;
        if (c.merged != 0) continue;
        // An unpopulated country consumes a draw. A merged country does not.
        var populated: f64 = 0;
        for (sites) |population| if (population >= 1) {
            populated = 1;
            break;
        };
        const size = 8 + 2 * names.len;
        if (size > scratch.len - end) return false;
        c.offset = number(end);
        scratch[end..][0..8].* = .{ populated, c.names, -1, 0, h.given, h.family, 0, 0 };
        for (names, 0..) |pair, j| scratch[end + 8 + 2 * j ..][0..2].* = pair;
        end += size;
    }
    if (geography.len != 0 or !social.generations(scratch[0..end])) return false;
    h.state = scratch[0];
    var dead: usize = 0;
    var kept: usize = 0;
    for (0..people.len) |j| {
        if (scratch[5 + 2 * j] == 0) {
            survivors[kept] = number(j);
            kept += 1;
        }
        const i = people.len - 1 - j;
        if (scratch[5 + 2 * i] == 0) continue;
        const p = people[i];
        const country = count(p.country, countries.len - 1) orelse return false;
        const role = count(p.role, width - 1) orelse return false;
        const value = &bonuses[country * width + role];
        value.* -= 1;
        deaths[dead] = .{ .index = number(i), .bonus = value.* };
        dead += 1;
    }
    var added: usize = 0;
    for (countries, 0..) |*c, i| {
        if (c.offset < 0) continue;
        const slot: usize = @intFromFloat(c.offset);
        const choice = scratch[slot + 2];
        if (choice < 0) continue;
        const role = count(choice, roles - 1) orelse return false;
        const value = &bonuses[i * width + role];
        if (std.math.isNan(value.*)) value.* = 0;
        value.* += 1;
        c.serial = h.serial;
        h.serial += 1;
        births[added] = .{ .index = number(i), .bonus = value.* };
        added += 1;
    }
    h.deaths = number(dead);
    h.survivors = number(kept);
    h.births = number(added);
    return true;
}

test "merged countries lose officials without drawing, deaths newest first" {
    var data: [14 + 4 * 4 + 5 + 1 + 3 * 4 + 2 + 5 + 2 * 4 + 8]f64 = @splat(0);
    data[0..14].* = .{ 1, 100, 365, 5, 4, 1, 1, 1, 1, 1, 0, 0, 0, 0 };
    data[14..30].* = .{ 0, 0, 0, 100, 0, 0, 80, 50, 0, 0, 1, 99, 0, 0, 80, 50 };
    data[30] = 1;
    data[35] = 4;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(1, data[0]);
    try std.testing.expectEqual(2, data[10]);
    try std.testing.expectEqual(2, data[12]);
    try std.testing.expectEqualSlices(f64, &.{ 2, 3, 0, 2 }, data[36..40]);
    try std.testing.expectEqualSlices(f64, &.{ 1, 3 }, data[44..46]);
    data[31] = 1;
    try std.testing.expect(!close(&data));
}
test "populated nation appoints after an empty one consumed its chance" {
    const random = @import("random.zig");
    var seed: u32 = 0;
    var expected: u32 = undefined;
    while (true) : (seed += 1) {
        expected = seed;
        _ = random.sample(&expected);
        if (random.sample(&expected) < 0.006) break;
    }
    var data: [14 + 10 + 2 + 2 + 4 + 5 + 16]f64 = @splat(0);
    data[0..14].* = .{ @floatFromInt(seed), 100, 365, 41, 0, 2, 1, 1, 2, 3, 0, 0, 0, 2 };
    data[15] = 1;
    data[20] = 1;
    data[26] = 0.999;
    data[27] = 1;
    var truncated = data;
    try std.testing.expect(!close(truncated[0 .. truncated.len - 1]));
    try std.testing.expect(close(&data));
    for (0..5) |_| _ = random.sample(&expected);
    try std.testing.expectEqual(@as(f64, @floatFromInt(expected)), data[0]);
    try std.testing.expectEqual(42, data[3]);
    try std.testing.expectEqual(1, data[11]);
    try std.testing.expectEqual(41, data[23]);
    try std.testing.expectEqualSlices(f64, &.{ 1, 1 }, data[28..30]);
}
