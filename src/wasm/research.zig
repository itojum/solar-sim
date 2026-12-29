const std = @import("std");

// Preserve summation order across chunks. A campus without electricity
// still contributes its workforce to the education denominator.
pub fn capacity(x: []const f64, out: []f64) usize {
    if (x.len < 7 or (x.len - 7) % 6 != 0) return 0;
    const tier = x[0];
    var head = x[2];
    var effective = x[3];
    var faculty = x[4];
    var spent = x[5];
    var educated = x[6];
    var k: usize = 7;
    while (k < x.len) : (k += 6) {
        head += x[k];
        effective += x[k + 1] * (1 + 0.05 * x[k + 2]);
        faculty += x[k + 3];
        spent += x[k + 4];
        educated += x[k] * x[k + 5];
    }
    const stage = @max(0, tier - 2);
    const labs = 0.003 + stage * 0.0035;
    const teachers = 0.0015 + stage * 0.002;
    const funding = 0.0015 + stage * 0.0016;
    const coverage = if (head > 0) @min(2, effective / (labs * head), faculty / (teachers * head), spent / (funding * head)) else 0;
    const teams = @sqrt(@max(0, coverage));
    const parallel = 1 + @max(0, teams - 1) * @max(0, (tier - 3) / 2);
    const potential = @log10(1 + effective) / 6 * (1 + 0.12 * x[1]) * parallel;
    const education = if (head > 0) educated / head else 0;
    const cap = (0.5 + education * 1.15) * parallel;
    const support = if (tier <= 2) 1 else @min(1, teams);
    out[0..10].* = .{ head, effective, faculty, spent, educated, education, potential, cap, support, @min(cap, potential) * support };
    for (out[0..10]) |v| if (!std.math.isFinite(v)) return 0;
    return 10;
}
pub fn select(x: []const f64, out: []f64) usize {
    if (x.len < 2 or (x.len - 2) % 5 != 0 or x[1] <= 0) return 0;
    const hesitation = 0.23 + (50 - x[0]) * 0.003;
    var best: f64 = -1;
    var index: f64 = -1;
    var k: usize = 2;
    while (k < x.len) : (k += 5) {
        const value = (x[k] + x[k + 1] * (2.4 / x[1]) + x[k + 2]) / (x[k + 3] * (1 + hesitation * (x[k + 4] - 2)));
        if (!std.math.isFinite(value)) return 0;
        if (value > best) {
            best = value;
            index = @floatFromInt((k - 2) / 5);
        }
    }
    out[0] = index;
    return 1;
}
pub const Budget = extern struct { head: f64, limit: f64, depth: f64, peak: f64, shortfall: f64 };
pub fn maintain(x: Budget) [3]f64 {
    const funding = @max(0, x.limit) * 30 / 365.2425 / x.head;
    const peak = @max(funding, x.peak * 0.999);
    const upkeep = @max(x.depth * 0.0016, peak * 0.32) * x.head * 365.2425 / 30;
    const shortage = if (upkeep > 0) @max(0, 1 - x.limit / upkeep) else 0;
    return .{ peak, upkeep, @max(0, x.shortfall + if (shortage > 0) shortage else -2) };
}
test "selection keeps first tied design and skips missing prerequisites supplied by the caller" {
    var out: [10]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 1), select(&.{ 50, 3, 1, 0, 0, 1, 2, 1, 0, 0, 1, 2 }, &out));
    try std.testing.expectEqual(@as(f64, 0), out[0]);
    try std.testing.expectEqual(@as(usize, 1), select(&.{ 50, 3 }, &out));
    try std.testing.expectEqual(@as(f64, -1), out[0]);
    try std.testing.expectEqual(@as(usize, 10), capacity(&.{ 3, 0, 0, 0, 0, 0, 0, 500, 0, 0, 0, 0, 0 }, &out));
    try std.testing.expectEqual(@as(f64, 500), out[0]);
    try std.testing.expectEqual(@as(f64, 0), out[9]);
}

// Only partners ahead of the current project are supplied. Keep the first
// equal offer, including when the candidate list spans multiple chunks.
pub fn progress(x: []const f64, out: []f64) usize {
    if (x.len < 10 or (x.len - 10) % 7 != 0 or x[6] <= 0) return 0;
    const absorb = @min(1, (0.1 + x[0] * 0.7 + @max(0, x[1] - x[2]) * 0.55) * x[3]);
    const teaching = [_]f64{ 0, 0.9, 0.8, 0.7, 0.7, 0.38 };
    var best = x[7];
    var source = x[8];
    var channel = x[9];
    var i: usize = 10;
    while (i < x.len) : (i += 7) {
        const trust = x[i];
        if (trust < -45 or x[i + 1] != 0) continue;
        const route: usize = if (x[i + 2] != 0) 1 else if (x[i + 3] != 0) 2 else if (x[i + 4] != 0) (if (trust >= 72 and x[i + 5] >= 2) @as(usize, 4) else 0) else if (trust >= 50 and x[i + 5] > 0) 3 else if (x[i + 6] > 1e-6) 5 else 0;
        const bonus = absorb * teaching[route];
        if (bonus > best) {
            best = bonus;
            source = @floatFromInt((i - 10) / 7);
            channel = @floatFromInt(route);
        }
    }
    const value = x[4] + x[5] * (1 + best) / x[6];
    out[0..5].* = .{ best, source, channel, value, @max(0, value - 1) * x[6] };
    return 5;
}
test "defence research requires a strong treaty and never falls back to trade" {
    var out: [5]f64 = undefined;
    const rows = [_]f64{ 1, 1, 1, 1, 0.95, 1, 10, 0, -1, 0, 71, 0, 0, 0, 1, 2, 1, 72, 0, 0, 0, 1, 2, 1, 99, 1, 1, 1, 0, 3, 1 };
    try std.testing.expectEqual(@as(usize, 5), progress(&rows, &out));
    try std.testing.expectEqual(@as(f64, 1), out[1]);
    try std.testing.expectEqual(@as(f64, 4), out[2]);
    try std.testing.expectApproxEqAbs(@as(f64, 1.06), out[4], 1e-12);
}
