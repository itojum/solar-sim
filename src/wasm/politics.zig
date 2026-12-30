const std = @import("std");
const random = @import("random.zig");
const clamp = std.math.clamp;

pub const Contact = extern struct {
    rng: f64,
    elapsed: f64,
    competition: f64,
    shortage: f64,
    military: f64,
    trade: f64,
    before: f64,
    restraint: f64,
    targets: f64,
};
fn state(n: f64) ?u32 {
    if (!(n >= 0 and n <= 4294967295 and @floor(n) == n)) return null;
    return @intFromFloat(n);
}
// The border dispute has a specific target. Consume a second draw only
// for a declaration against a country without a competing settlement.
pub fn negotiate(x: Contact) [3]f64 {
    var rng = state(x.rng) orelse return @splat(std.math.nan(f64));
    const grievance = x.competition * 12 + x.shortage * 9 + x.military * 0.055 - x.trade * 0.047;
    const restraint = if (x.before >= -15) x.restraint else 0;
    const after = clamp(x.before + random.sample(&rng) * 16 - 8 - grievance + @max(0, grievance) * restraint, -100, 100);
    var target: f64 = -1;
    if (after <= -57 and x.elapsed >= 365.2425 * 12 and x.targets > 0) {
        target = if (x.competition != 0) 0 else @floor(random.sample(&rng) * x.targets);
    }
    return .{ @floatFromInt(rng), after, target };
}

pub const Siege = extern struct {
    rng: f64,
    defence: f64,
    ready: f64,
    weapons: f64,
    fuel: f64,
    reserve: f64,
    supply: f64,
    strength: f64,
    population: f64,
    inhabited: f64,
    city: f64,
    unrest: f64,
    damage: f64,
    siege: f64,
    colony: f64,
    capital: f64,
};
pub fn battle(x: Siege) [8]f64 {
    var rng = state(x.rng) orelse return @splat(std.math.nan(f64));
    const defence = x.defence * (0.3 + 0.3 * random.sample(&rng)) * @as(f64, if (x.ready != 0) 1.15 else 1);
    const loss = @as(f64, if (x.weapons >= 4) 0.8 else 1) * @as(f64, if (x.fuel > x.reserve * 0.25) 4 else 10);
    const supply = @max(0, x.supply - loss);
    const strength = @max(0, x.strength - defence * (0.017 + random.sample(&rng) * 0.034));
    const unrest = if (x.inhabited != 0) clamp(x.unrest + 1.5, 0, 100) else x.unrest;
    const exposed = if (x.city != 0) @max(0.12, 1 / @sqrt(1 + x.population / 1e7)) else 1;
    const damage = clamp(x.damage + 0.04 * exposed * @as(f64, if (x.ready != 0) 0.8 else 1), 0, 1);
    const siege = x.siege + clamp(7 * strength / @max(defence, 1), 0, 24);
    const finished = siege >= 100 or supply <= 0 or strength <= 1;
    const capture = siege >= 100 and x.colony != 0 and x.capital == 0;
    return .{ @floatFromInt(rng), supply, strength, unrest, damage, siege, @floatFromInt(@intFromBool(finished)), @floatFromInt(@intFromBool(capture)) };
}

test "the truce horizon and competing colonies preserve random consumption" {
    var x = std.mem.zeroes(Contact);
    x.before = -100;
    x.targets = 4;
    const first = random.roll(0);
    try std.testing.expectEqual(@as(f64, -1), negotiate(x)[2]);
    x.elapsed = 5000;
    try std.testing.expectEqual(@as(f64, @floatFromInt(random.roll(first.state).state)), negotiate(x)[0]);
    x.competition = 1;
    try std.testing.expectEqual(@as(f64, @floatFromInt(first.state)), negotiate(x)[0]);
    try std.testing.expectEqual(@as(f64, 0), negotiate(x)[2]);
}
test "a capital cannot be transferred by a siege" {
    var x = std.mem.zeroes(Siege);
    x.colony = 1;
    x.strength = 100;
    x.siege = 76;
    x.supply = 3;
    try std.testing.expectEqual(@as(f64, 1), battle(x)[7]);
    x.capital = 1;
    try std.testing.expectEqual(@as(f64, 0), battle(x)[7]);
    x.siege = 0;
    try std.testing.expectEqual(@as(f64, 1), battle(x)[6]);
}
