const std = @import("std");
const politics = @import("politics.zig");

// The host appends rows in reverse war order. Transit consumes supply only
// after departure and does not advance the battle random stream. Stop at
// the first peace: a capture, return voyage or change of sovereignty may
// change the next siege's defender, home port and fuel balance.
const Row = extern struct {
    transit: f64,
    depart: f64,
    siege: politics.Siege,
};
const width = @sizeOf(Row) / 8;
pub fn resolve(data: []f64) bool {
    if (data.len < 4 + width or (data.len - 4) % width != 0) return false;
    const day = data[0];
    const year = data[1];
    var state = data[2];
    data[3] = 0;
    var k: usize = 4;
    while (k < data.len) : (k += width) {
        const row: *const Row = @ptrCast(&data[k]);
        var x = row.siege;
        data[3] += 1;
        if (row.transit != 0) {
            const supply = if (row.depart <= day) @max(8, x.supply - 0.8) else x.supply;
            data[k..][0..2].* = .{ 0, supply };
            continue;
        }
        x.rng = state;
        const result = politics.battle(x);
        for (result) |v| if (!std.math.isFinite(v)) return false;
        state = result[0];
        data[2] = state;
        const won = result[5] >= 100;
        const capture = result[7] != 0;
        const finished = result[6] != 0;
        data[k..][0..12].* = .{
            if (finished) 2 else 1, result[1],         result[2],                            result[3],                   result[4],      result[5],
            result[7],              if (won) 1 else 0, if (won and x.capital != 0) 1 else 0, if (result[2] > 1) 1 else 0, day + 4 * year, if (capture and x.inhabited != 0) 24 else 0,
        };
        if (capture) data[k + 3] = if (x.inhabited != 0) 42 else 0;
        if (finished) break;
    }
    return true;
}

test "a departure, a wait and a capital surrender consume exactly one siege and stop before the next one" {
    var rows: [4 + 4 * width]f64 = @splat(0);
    rows[0..4].* = .{ 100, 365, 17, 0 };
    const wars: []Row = @ptrCast(rows[4..]);
    wars[0].transit = 1;
    wars[0].depart = 100;
    wars[0].siege.supply = 8.5;
    wars[1].transit = 1;
    wars[1].depart = 101;
    wars[1].siege.supply = 20;
    wars[2].siege.siege = 99;
    wars[2].siege.strength = 1000;
    wars[2].siege.capital = 1;
    wars[2].siege.colony = 1;
    wars[2].siege.rng = 17;
    const result = politics.battle(wars[2].siege);
    try std.testing.expect(resolve(&rows));
    try std.testing.expectEqual(result[0], rows[2]);
    try std.testing.expectEqual(@as(f64, 3), rows[3]);
    try std.testing.expectEqual(@as(f64, 8), rows[5]);
    try std.testing.expectEqual(@as(f64, 20), rows[5 + width]);
    try std.testing.expectEqual([5]f64{ 0, 1, 1, 1, 1560 }, rows[10 + 2 * width ..][0..5].*);
    try std.testing.expect(!resolve(rows[0 .. rows.len - 1]));
}
