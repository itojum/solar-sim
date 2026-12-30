const std = @import("std");
const economy = @import("economy.zig");
const policy = @import("industrialPolicy.zig");
const accounts = @import("factoryAccounts.zig");

// A normal running line already supplied its recipe to closeRegion. Idle
// lines and regional power adjustments can have a distinct review recipe.
const Row = extern struct {
    review: policy.Review,
    item: f64,
    expansion: f64,
};

fn index(value: f64, end: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(end))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}

pub fn run(data: []f64, region: *const economy.Region, entries: []const economy.Pair, first_pair: usize, next: *const [40]f64, renewal: []const f64, sites: []const f64, invoices: []const f64) bool {
    const width = @sizeOf(Row) / @sizeOf(f64);
    if (data.len < 2 or first_pair > entries.len) return false;
    const n = index(data[0], (data.len - 2) / width + 1) orelse return false;
    const rows: []Row = @ptrCast(data[2 .. 2 + n * width]);
    var extra = data[2 + n * width ..];
    for (rows) |*row| {
        if (row.item == -1) continue;
        const i = index(row.item, 40) orelse return false;
        if (i < 5) return false;
        const r = &row.review;
        if (row.expansion != -1) r.lines = 1 + renewal[index(row.expansion, renewal.len) orelse return false];
        r.stock = region.stock[i];
        r.target = region.demand.target[i];
        r.quote = next[i];
        r.available = region.available[i];
        r.made = region.made[i] + (if (i == 5) region.emergency_made else 0);
        r.critical = if (region.recovery != 0 and i >= 34 and i <= 36) 1 else 0;
        var recipe: []const economy.Pair = &.{};
        if (r.count != 0) {
            const k = index(r.count, extra.len / 2 + 1) orelse return false;
            recipe = @ptrCast(extra[0 .. 2 * k]);
            extra = extra[2 * k ..];
        } else if (r.allowed != 0 and (r.stock < r.target or r.made > 0)) {
            // A staffing stop may leave an otherwise eligible line without
            // a production recipe. The host must quote that one locally.
            if (region.costs.enabled[i] == 0) {
                row.item = -1;
                continue;
            }
            const start = if (i == 5) first_pair else index(region.recipe_end[i - 1], entries.len + 1) orelse return false;
            const end = index(region.recipe_end[i], entries.len + 1) orelse return false;
            if (start < first_pair or start > end) return false;
            recipe = entries[start..end];
        }
        var inputs: f64 = 0;
        var ready = true;
        for (recipe) |pair| {
            const j = index(pair.key, i) orelse return false;
            const price = if (j < 5) region.price[j] else next[j];
            inputs += pair.value * price;
            ready = ready and region.stock[j] > 0;
        }
        policy.evaluate(r, inputs, ready, region.stock[2], data[1]);
        // An idle line with adequate stock only refreshes its cost. Even
        // emergency output must not open a new request for cargo finance.
        if (r.rate == 0 and r.target <= r.stock) r.batch = 0;
        if (!std.math.isFinite(r.fixed) or !std.math.isFinite(r.materials) or !std.math.isFinite(r.batch) or !std.math.isFinite(r.overhead)) return false;
    }
    if (extra.len == 0) return true;
    if (n > extra.len / accounts.firm_words) return false;
    const firms: []accounts.Firm = @ptrCast(extra[0 .. n * accounts.firm_words]);
    for (rows, firms, 0..) |*row, *f, k| {
        if (row.item == -1) {
            f.status = 0;
            continue;
        }
        if (row.item != f.item) return false;
        // Recipe counts are no longer needed. Keep an absolute link for
        // the subsequent district close without scanning every branch.
        row.review.count = @floatFromInt(data.len - extra.len + k * accounts.firm_words);
        if (!accounts.close(data, &row.review, @intFromFloat(row.item), f, region, next, renewal, sites, invoices)) return false;
    }
    return true;
}

pub fn factoryAccounts(data: []const f64, i: usize) ?*const accounts.Firm {
    const width = @sizeOf(Row) / 8;
    if (data.len < 2 + accounts.firm_words) return null;
    const n = index(data[0], (data.len - 2) / width + 1) orelse return null;
    const rows: []const Row = @ptrCast(data[2 .. 2 + n * width]);
    for (rows) |*row| {
        if (row.item != @as(f64, @floatFromInt(i))) continue;
        const k = index(row.review.count, data.len - accounts.firm_words + 1) orelse return null;
        if (k < 2 + n * width) return null;
        const f: *const accounts.Firm = @ptrCast(data[k..].ptr);
        return if (f.status == 2 and f.item == row.item) f else null;
    }
    return null;
}

test "review uses the current region's recipe, fresh input quotes, emergency output and renewal" {
    const width = @sizeOf(Row) / 8;
    var data: [2 + 2 * width + 4]f64 = @splat(0);
    data[0] = 2;
    const rows: []Row = @ptrCast(data[2..][0 .. width * 2]);
    const oxygen = &rows[0].review;
    rows[0].item = 5;
    rows[0].expansion = 1;
    oxygen.rate = 0.5;
    oxygen.normal = 4;
    oxygen.scale = 2;
    oxygen.allowed = 1;
    oxygen.price = 10;
    const idle = &rows[1].review;
    rows[1].item = 34;
    rows[1].expansion = -1;
    idle.allowed = 1;
    idle.normal = 1;
    idle.scale = 4;
    idle.lines = 1;
    idle.count = 2;
    data[2 + 2 * width ..].* = .{ 2, 2, 15, 3 };
    var r = std.mem.zeroes(economy.Region);
    var next: [40]f64 = @splat(0);
    r.recovery = 1;
    r.price[0] = 3;
    r.price[2] = 2;
    r.price[15] = 100;
    r.costs.enabled[5] = 1;
    r.recipe_end[5] = 2;
    r.stock[2] = 1;
    r.stock[5] = 1;
    r.stock[15] = 1;
    r.available[5] = 13;
    r.made[5] = 3;
    r.emergency_made = 1;
    r.demand.target[5] = 10;
    r.demand.target[34] = 2;
    next[5] = 10;
    next[15] = 8;
    next[34] = 40;
    const recipe = [_]economy.Pair{ .{ .key = 0, .value = 999 }, .{ .key = 0, .value = 2 } };
    try std.testing.expect(run(&data, &r, &recipe, 1, &next, &.{ 0, 0.5 }, &.{}, &.{}));
    try std.testing.expectEqual(54, oxygen.materials);
    try std.testing.expectEqual(78, oxygen.batch);
    try std.testing.expectEqual(1.5, oxygen.lines);
    try std.testing.expectEqual(56, idle.materials);
    try std.testing.expectEqual(1, idle.critical);
    try std.testing.expectEqual(1, idle.opportunity);
    r.stock[15] = 0;
    try std.testing.expect(run(&data, &r, &recipe, 1, &next, &.{ 0, 0.5 }, &.{}, &.{}));
    try std.testing.expectEqual(0, idle.opportunity);
    try std.testing.expect(!run(&data, &r, &recipe, 1, &next, &.{0}, &.{}, &.{}));
    try std.testing.expect(!run(data[0 .. data.len - 1], &r, &recipe, 1, &next, &.{ 0, 0.5 }, &.{}, &.{}));
}

test "an ineligible factory owes overhead but requests no inputs" {
    var data: [2 + @sizeOf(Row) / 8]f64 = @splat(0);
    data[0] = 1;
    const row: *Row = @ptrCast(data[2..].ptr);
    row.item = 15;
    row.expansion = -1;
    row.review.normal = 1;
    row.review.scale = 4;
    row.review.price = 10;
    row.review.lines = 1;
    var r = std.mem.zeroes(economy.Region);
    r.demand.target[15] = 7;
    const next: [40]f64 = @splat(10);
    try std.testing.expect(run(&data, &r, &.{}, 0, &next, &.{}, &.{}, &.{}));
    try std.testing.expectEqual(0.48, row.review.fixed);
    try std.testing.expectEqual(0, row.review.wanted);
    try std.testing.expectEqual(0, row.review.opportunity);
    row.review.allowed = 1;
    try std.testing.expect(run(&data, &r, &.{}, 0, &next, &.{}, &.{}, &.{}));
    try std.testing.expectEqual(-1, row.item);
}
