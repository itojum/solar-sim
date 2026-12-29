// Offline single-market replay. No imports from the browser or host clock.
const std = @import("std");
const economy = @import("economy.zig");
const Column = [40]f64;
const State = extern struct {
    stock: Column,
    made: Column,
    sold: Column,
    elapsed: f64,
    slot: f64,
    rng: f64,
    closings: f64,
    commands: f64,
    sales: f64,
    buyer_flow: f64,
};
const Day = extern struct {
    before: Column,
    after: Column,
    rng: f64,
    accident: f64,
    discovery: f64, // food reserve after discovery, negative if absent
};
var state: State = undefined;
var days: [30]Day = undefined;
var region: economy.Region = undefined;
var pairs: [1644]economy.Pair = undefined;
var display: [5]f64 = undefined;

export fn checkpoint() *State {
    return &state;
}
export fn daily() *[30]Day {
    return &days;
}
export fn conditions() *economy.Region {
    return &region;
}
export fn materials() *[1644]economy.Pair {
    return &pairs;
}
export fn stateBytes() usize {
    return @sizeOf(State);
}
export fn dayBytes() usize {
    return @sizeOf(Day);
}
export fn inspect(item: usize) ?*[5]f64 {
    if (item >= 40) return null;
    display = .{ state.elapsed, state.stock[item], state.made[item], state.sold[item], state.sales };
    return &display;
}

fn valid(x: f64) bool {
    return std.math.isFinite(x) and x >= 0;
}
fn transfer(s: *State, delta: *const Column) bool {
    for (&s.stock, delta) |*value, change| {
        const next = value.* + change;
        // Net movements are recorded as differences of two f64 balances.
        if (!std.math.isFinite(next) or next < -1e-10 * @max(1, value.*)) return false;
        value.* = @max(0, next);
    }
    return true;
}

fn close(s: *State, count: usize) bool {
    // The tape contains orders, capacity, prices and recipes, never inventory.
    var r = region;
    r.stock = s.stock;
    // Dock allocations mutate the pairs. A rejected request must be retryable.
    var working: [1644]economy.Pair = undefined;
    @memcpy(working[0..count], pairs[0..count]);
    var cursor: usize = 0;
    if (!economy.close(&r, working[0..count], &cursor) or cursor != count) return false;
    s.stock = r.stock;
    var revenue: f64 = 0;
    for (5..40) |i| {
        const sold = r.purchased[i];
        if (!valid(sold) or sold > s.stock[i] or !valid(r.made[i]) or !valid(r.price[i])) return false;
        s.stock[i] -= sold;
        s.made[i] = r.made[i];
        s.sold[i] = sold;
        revenue += sold * r.price[i];
    }
    s.sales += revenue;
    s.buyer_flow -= revenue;
    s.closings += 1;
    return valid(s.sales) and s.sales == -s.buyer_flow;
}

// One request ends at the next closing or intervention. Positive return is
// days committed in the low byte, plus flags for close (256) and command
// (512). A negative return rejects the batch without publishing partial days.
export fn advance(n: usize, count: usize) i32 {
    if (n == 0 or n > days.len or count > pairs.len or !valid(state.slot) or state.slot >= 30 or @floor(state.slot) != state.slot) return -1;
    var next = state;
    for (days[0..n], 0..) |*day, i| {
        if (!transfer(&next, &day.before)) return -1;
        next.elapsed += 1;
        next.slot += 1;
        if (next.slot == 30) {
            if (!close(&next, count)) return -1;
            next.slot = 0;
        }
        if (!transfer(&next, &day.after)) return -1;
        if (day.accident == 1) {
            for (next.stock[0..5]) |*stock| stock.* *= 0.44;
            next.commands += 1;
        } else if (day.accident != 0) return -1;
        if (day.discovery >= 0) {
            if (!valid(day.discovery)) return -1;
            next.stock[3] = @max(next.stock[3], day.discovery);
            next.commands += 1;
        } else if (day.discovery != -1) return -1;
        if (!std.math.isFinite(day.rng) or @floor(day.rng) != day.rng) return -1;
        next.rng = day.rng;
        if (next.slot == 0 or day.accident == 1 or day.discovery >= 0 or i + 1 == n) {
            state = next;
            var result: i32 = @intCast(i + 1);
            if (next.slot == 0) result |= 256;
            if (day.accident == 1 or day.discovery >= 0) result |= 512;
            return result;
        }
    }
    unreachable;
}
