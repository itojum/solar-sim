const labor = @import("labor.zig");
const ground = @import("ground.zig");
const companies = @import("companies.zig");
const bonds = @import("bonds.zig");
const demography = @import("demography.zig");
const budget = @import("budget.zig");
const chain = @import("chain.zig");
const households = @import("households.zig");
// Browser and Node share this entry. No event tape or host callbacks.
const std = @import("std");
const nav = @import("navigation.zig");
const cruise = @import("cruise.zig");
const rules = @import("rules.zig");
const market = @import("market.zig");
const fleet = @import("fleet.zig");
const research = @import("research.zig");
comptime {
    _ = @import("economy.zig");
    _ = @import("clearing.zig");
    _ = @import("monthly.zig");
    _ = @import("utilities.zig");
    _ = @import("journal.zig");
}

// Each draw is a pair (state after consuming, output bits). Unused words
// and future calendar rows are caches, never part of a save.
const random = @import("random.zig");
const Draw = random.Draw;
const roll = random.roll;
const politics = @import("politics.zig");
var draws: [256]Draw = undefined;
export fn randomBlock(state: u32) *[256]Draw {
    var current = state;
    for (&draws) |*d| {
        d.* = roll(current);
        current = d.state;
    }
    return &draws;
}

const Day = extern struct { day: f64, phase: f64 };
var days: [30]Day = undefined;
export fn calendar(current: f64) *[30]Day {
    const elapsed = current - 9496.5;
    if (!(elapsed >= 0 and elapsed <= 4294967295 and @floor(elapsed) == elapsed)) return &days;
    const first: usize = @intFromFloat(@mod(elapsed, 30));
    for (&days, 1..) |*d, i| d.* = .{ .day = current + @as(f64, @floatFromInt(i)), .phase = @floatFromInt((first + i) % 30) };
    return &days;
}

// Shared, synchronous scratch space below __heap_base. Batch independent
// decisions together. A later call overwrites the returned slice.
var input: [4096]f64 = undefined;
var output: [4096]f64 = undefined;
export fn ruleInput() *[4096]f64 {
    return &input;
}
export fn ruleOutput() *[4096]f64 {
    return &output;
}
fn apply(comptime T: type, comptime evaluate: anytype, n: usize) usize {
    const width = @sizeOf(T) / 8;
    if (n == 0 or n > input.len or n % width != 0) return 0;
    var end: usize = 0;
    var offset: usize = 0;
    while (offset < n) : (offset += width) {
        const result = evaluate(@as(*const T, @ptrCast(&input[offset])).*);
        if (end + result.len > output.len) return 0;
        for (result) |v| if (!std.math.isFinite(v)) return 0;
        @memcpy(output[end..][0..result.len], &result);
        end += result.len;
    }
    return end;
}
fn route(n: usize) usize {
    if (n != 4) return 0;
    _ = nav.plan(input[0..4], &output) orelse return 0;
    if (output[0] < 0) {
        @memset(output[3..9], 0);
        return 9;
    }
    const from: usize = @intFromFloat(input[0]);
    const to: usize = @intFromFloat(input[1]);
    const a = nav.endpoint(from, output[0]);
    const b = nav.endpoint(to, output[1]);
    output[3..6].* = a.p;
    _ = @import("transfer.zig").solve(.{ .depart = output[0], .days = output[1] - output[0], .local = if (nav.planet(from) == nav.planet(to)) 1 else 0, .r1 = a.p, .r2 = b.p, .origin = a.v, .destination = b.v }, output[6..9]) orelse return 0;
    return 9;
}
export fn runRule(kind: u32, n: usize) usize {
    return switch (kind) {
        1 => apply(rules.Firm, rules.firm, n),
        2 => apply(rules.Home, rules.home, n),
        4 => apply(rules.Offer, rules.contract, n),
        5 => apply(rules.Policy, rules.duty, n),
        6 => apply(rules.Frontier, rules.frontier, n),
        8 => route(n),
        9 => if (n <= input.len) rules.fleet(input[0..n], &output) orelse 0 else 0,
        10 => apply(rules.Loan, rules.fund, n),
        11 => apply(rules.Extension, rules.extend, n),
        14 => apply(rules.Finance, rules.credit, n),
        18 => if (n <= input.len) cruise.live(input[0..n], &output) else 0,
        19 => intervention(n),
        20 => totals(n),
        21 => apply(market.Store, market.orders, n),
        22 => apply(market.Pair, market.quote, n),
        23 => apply(politics.Contact, politics.negotiate, n),
        25 => apply(fleet.Voyage, fleet.assess, n),
        26 => apply(fleet.Job, fleet.yard, n),
        27 => if (n <= input.len) research.capacity(input[0..n], &output) else 0,
        28 => if (n <= input.len) research.select(input[0..n], &output) else 0,
        29 => apply(research.Budget, research.maintain, n),
        30 => if (n <= input.len) research.progress(input[0..n], &output) else 0,
        31 => if (n <= input.len) households.district(input[0..n], &output) else 0,
        33 => if (n <= input.len) chain.closing(input[0..n], &output) else 0,
        34 => apply(chain.Year, chain.link, n),
        35 => apply(budget.Finance, budget.plan, n),
        36 => if (n <= input.len) budget.distribute(input[0..n], &output) else 0,
        37 => apply(demography.Month, demography.close, n),
        38 => apply(demography.Population, demography.plan, n),
        39 => apply(bonds.Market, bonds.rates, n),
        40 => if (n <= input.len) bonds.bids(input[0..n], &output) else 0,
        41 => if (n <= input.len) bonds.clear(input[0..n], &output) else 0,
        42 => apply(rules.Purchase, rules.reserve, n),
        43 => if (n <= input.len) labor.recruit(input[0..n], &output) else 0,
        44 => if (n <= input.len) labor.renew(input[0..n], &output) else 0,
        48 => if (n <= input.len) ground.open(input[0..n], &output) else 0,
        49 => if (n <= input.len) ground.budget(input[0..n], &output) else 0,
        50 => if (n <= input.len) ground.gaps(input[0..n], &output) else 0,
        53 => if (n <= input.len) companies.report(input[0..n], &output) else 0,
        54 => if (n <= input.len) companies.settle(input[0..n], &output) else 0,
        55 => apply(companies.Closing, companies.finish, n),
        56 => if (n <= input.len) companies.sample(input[0..n], &output) else 0,
        57 => if (n <= input.len) companies.rate(input[0..n], &output) else 0,
        58 => if (n <= input.len) companies.close(input[0..n], &output) else 0,
        59 => if (n <= input.len) companies.relief(input[0..n], &output) else 0,
        62 => if (n <= input.len) ground.round(input[0..n], &output) else 0,
        63 => if (n <= input.len) ground.settle(input[0..n], &output) else 0,
        67 => if (n <= input.len) labor.reconcile(input[0..n], &output) else 0,
        68 => if (n <= input.len) labor.reservation(input[0..n], &output) else 0,
        69 => if (n <= input.len) labor.retrain(input[0..n], &output) else 0,
        else => 0,
    };
}

// Region records: millions, city count and seven population shares.
// Slot one runs in reverse to preserve the industrial portfolio order.
export fn founders(n: usize) usize {
    if (n == 0 or n > input.len / 9) return 0;
    var end: usize = 0;
    for (0..7) |slot| {
        for (0..n) |j| {
            const index = if (slot == 1) n - 1 - j else j;
            const row = input[index * 9 ..][0..9];
            if (!(row[0] > 0 and row[1] >= 2 and row[1] <= 7 and @floor(row[1]) == row[1])) return 0;
            if (slot >= @as(usize, @intFromFloat(row[1]))) continue;
            const pop = row[0] * row[slot + 2] * 10000;
            if (!(pop > 0 and std.math.isFinite(pop)) or end + 3 > output.len) return 0;
            output[end..][0..3].* = .{ @floatFromInt(index), @floatFromInt(slot), pop };
            end += 3;
        }
    }
    return end;
}

test "the next draw after restore is independent of prefetched values" {
    const values = randomBlock(0xffffffff).*;
    try std.testing.expectEqual(@as(u32, 0x6d2b79f4), values[0].state);
    try std.testing.expectEqual(values[128], randomBlock(values[127].state)[0]);
}
test "closing and next phase remain aligned on a fractional Julian day" {
    const range = calendar(9496.5 + 29);
    try std.testing.expectEqual(@as(f64, 0), range[0].phase);
    try std.testing.expectEqual(@as(f64, 1), range[1].phase);
    try std.testing.expectEqual(@as(usize, 0), runRule(1, 18));
}

// Effects on one inhabited or automated site. Command eligibility, names
// and the event journal use the same public IDs as existing saves.
fn intervention(n: usize) usize {
    if (n != 13) return 0;
    const kind = input[0];
    const unmanned = input[1] != 0;
    const stock = input[8..13];
    @memcpy(output[0..5], stock);
    output[5] = input[2]; // population
    output[6] = input[3]; // unrest
    output[7] = input[4]; // damage
    output[8] = input[5]; // level
    if (kind == 1) {
        output[8] = @max(1, input[5] - 1);
        output[7] = std.math.clamp(input[4] + @as(f64, if (input[6] != 0) 0.28 else 0.39), 0, 1);
        for (output[0..5]) |*s| s.* *= 0.44;
        if (!unmanned) output[6] = std.math.clamp(input[3] + 30, 0, 100);
    } else if (kind == 2 and !unmanned) {
        output[5] *= 0.82;
        output[6] = std.math.clamp(input[3] + 22, 0, 100);
    } else if (kind == 3 and !unmanned) {
        output[5] += @max(0, @floor(@min(input[2] * 0.15, input[6] - input[2] - input[7])));
    } else if (kind == 4) {
        if (!(input[6] >= 0 and input[6] < 5 and @floor(input[6]) == input[6])) return 0;
        const i: usize = @intFromFloat(input[6]);
        output[i] = @max(stock[i], input[7]);
        output[6] = std.math.clamp(input[3] - 12, 0, 100);
    } else return 0;
    for (output[0..9]) |v| if (!std.math.isFinite(v)) return 0;
    return 9;
}

// Statistics: sum sites in their original order, grouped by country.
// Extra orbital habitats contribute residents only. Preserve partial
// sums between input blocks to avoid changing floating-point grouping.
fn totals(n: usize) usize {
    if (n == 0 or n > input.len) return 0;
    const size = input[0];
    if (!(size >= 1 and size <= 1024 and @floor(size) == size)) return 0;
    const count: usize = @intFromFloat(size);
    const start = 1 + count * 3;
    if (n < start or (n - start) % 8 != 0) return 0;
    @memcpy(output[0 .. count * 3], input[1..start]);
    var i = start;
    while (i < n) : (i += 8) {
        const row = input[i..][0..8];
        if (!(row[0] >= 0 and row[0] < size and @floor(row[0]) == row[0])) return 0;
        const k = @as(usize, @intFromFloat(row[0])) * 3;
        output[k] += row[1];
        output[k + 1] += row[2];
        if (row[3] == 0) continue;
        const strength = if (row[4] != 0) 4 else (0.8 + 0.1 * row[5] + 0.1 * row[6]) * (9 + @log10(@max(1, row[1])) * 3 + (row[7] - 5) * 2);
        output[k + 2] += (0.6 + 0.4 * row[3]) * strength;
    }
    return count * 3;
}
