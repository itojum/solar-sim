const std = @import("std");
const random = @import("random.zig");

// A quote does not consume a draw. Assessing a leg samples its loss and,
// only on loss, its failure day. The arrival day is included.
pub const Voyage = extern struct {
    dv: f64,
    limit: f64,
    depart: f64,
    arrive: f64,
    warship: f64,
    cargo: f64,
    damage: f64,
    ai: f64,
    weapons: f64,
    engine: f64,
    navigation: f64,
    life: f64,
    wear: f64,
    paid: f64,
    day: f64,
    rng: f64,
};
pub fn assess(x: Voyage) [3]f64 {
    const load = std.math.clamp(x.dv / x.limit, 0, 1);
    const exposure = @min(0.09, 0.02 * std.math.log1p((x.arrive - x.depart) / 365.2425));
    const hazard = x.warship * 0.024 + 0.04 * x.damage;
    const protection = 1 - 0.02 * x.ai - @as(f64, if (x.weapons >= 2 and x.cargo != 0) 0.04 else 0) - 0.1 * (x.engine - 1) - 0.04 * (x.navigation - 1) - 0.05 * (x.life - 1);
    const risk = std.math.clamp((0.003 + 0.012 * (load * load) + exposure + hazard + 0.055 * (x.wear * x.wear * x.wear) * (2 - x.paid)) * protection, 0.001, 0.18);
    if (x.rng < 0) return .{ risk, -1, -1 };
    if (!(x.rng <= 4294967295 and @floor(x.rng) == x.rng and x.day > x.depart and x.day <= x.arrive)) return @splat(std.math.nan(f64));
    var seed: u32 = @intFromFloat(x.rng);
    const failure = if (random.sample(&seed) < risk) x.day + @floor(random.sample(&seed) * (x.arrive - x.day + 1)) else -1;
    return .{ risk, @floatFromInt(seed), failure };
}

pub const Job = extern struct {
    day: f64,
    valid: f64,
    start: f64,
    index: f64,
    slots: f64,
    open: f64,
    stopped: f64,
    progress: f64,
    days: f64,
    wear: f64,
    usage: f64,
    dv: f64,
};
// Action: 0 keep, 1 remove after ownership change, 2 return or scrap,
// 3 deliver or finish servicing. A mission only reserves a temporary slot.
pub fn yard(x: Job) [4]f64 {
    if (x.valid == 0) return .{ 1, x.stopped, x.progress, x.wear };
    if (x.start >= x.day) return .{ 0, x.stopped, x.progress, x.wear };
    if (x.index >= x.slots) {
        const since = if (x.stopped < 0) x.day else x.stopped;
        return .{ if (x.day - since + 1 >= 90) 2 else 0, since, x.progress, x.wear };
    }
    if (x.index >= x.open) return .{ 0, -1, x.progress, x.wear };
    const progress = x.progress + 1;
    if (progress < x.days) return .{ 0, -1, progress, x.wear };
    return .{ 3, -1, progress, @min(x.wear, @max(x.wear * 0.55, x.usage / 36000 + x.dv / 1170)) };
}
test "a quote and first day of a voyage consume different numbers of draws" {
    var x = std.mem.zeroes(Voyage);
    x.limit = 1;
    x.engine = 1;
    x.navigation = 1;
    x.life = 1;
    x.depart = 100;
    x.arrive = 101;
    x.day = 101;
    x.rng = -1;
    try std.testing.expectEqual(@as(f64, -1), assess(x)[1]);
    x.rng = 0;
    try std.testing.expectEqual(@as(f64, @floatFromInt(random.roll(0).state)), assess(x)[1]);
    var seed: u32 = 0;
    while (seed < 10000) : (seed += 1) {
        x.rng = @floatFromInt(seed);
        const a = assess(x);
        if (a[2] < 0) continue;
        try std.testing.expectEqual(@as(f64, 101), a[2]);
        try std.testing.expectEqual(@as(f64, @floatFromInt(random.roll(random.roll(seed).state).state)), a[1]);
        return;
    }
    return error.NoLossFound;
}
test "a temporary launch does not count as a yard outage" {
    var x = std.mem.zeroes(Job);
    x.valid = 1;
    x.start = 1;
    x.stopped = 100;
    x.day = 188;
    x.days = 1;
    try std.testing.expectEqual(@as(f64, 0), yard(x)[0]);
    x.day += 1;
    try std.testing.expectEqual(@as(f64, 2), yard(x)[0]);
    x.slots = 1;
    try std.testing.expectEqual(@as(f64, -1), yard(x)[1]);
    x.open = 1;
    try std.testing.expectEqual(@as(f64, 3), yard(x)[0]);
}
