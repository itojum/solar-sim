const std = @import("std");

pub const Group = extern struct {
    savings: f64,
    spent: f64,

    fn free(g: Group) f64 {
        return 0.1 * @max(0, g.savings - g.spent);
    }
};
pub const Site = extern struct {
    city: f64,
    eligible: f64,
    population: f64,
    capacity: f64,
    day: f64,
    built: f64,
    units: f64,
    opening: f64,
    cost: f64,
    price: f64,
    sale: f64,
    condition: f64,
    held: f64,
    used: f64,
    works: f64,
    orders: f64,
    groups: f64,
    due: f64,
    paid: f64,

    fn load(s: *const Site) f64 {
        return s.population + 0.2 * @max(0, s.capacity - s.population);
    }
    pub fn estimate(s: *const Site, dwelling: f64, year: f64) f64 {
        if (s.city == 0 or s.eligible == 0 or s.cost == 0 or std.math.isNan(s.cost)) return 0;
        const dear = s.price / s.cost;
        const age = if (s.units == 0) 1 else 1 + @min(0.5, @max(0, ((s.day - s.built) / year - 10) / 100));
        const extra = @max(0, dear - 1);
        const factor = if (s.opening != 0) std.math.clamp(2 - dear, 0, 1) else 1 / (1 + extra * extra);
        return s.load() * dwelling / 600 * age * factor;
    }

    pub fn buy(s: *Site, dwelling: f64, groups: []Group) void {
        s.paid = 0;
        if (s.city != 0) s.condition = @max(0.6, s.condition - 1.0 / 600.0);
        const units = @min(s.due, s.held);
        if (!(units > 0)) return;
        const price = if (s.sale != 0 and !std.math.isNan(s.sale)) s.sale else s.price;
        var savings: f64 = 0;
        for (groups) |g| savings += g.free();
        const paid = @min(units * price, savings);
        if (!(paid > 0)) return;
        for (groups) |*g| g.savings -= g.free() * paid / savings;
        const bought = @min(s.held, paid / price);
        s.condition = @min(1, s.condition + 1.25 * bought / (dwelling * @max(1, s.load())));
        s.held -= bought;
        s.used += bought;
        s.works += paid;
        s.orders += paid;
        s.paid = paid;
    }
};

fn run(data: []f64, comptime purchase: bool) bool {
    if (data.len == 0) return true;
    if (data.len < 2 or !(data[0] > 0 and data[1] > 0)) return false;
    const width = @sizeOf(Site) / 8;
    var rows = data[2..];
    while (rows.len != 0) {
        if (rows.len < width) return false;
        const s: *Site = @ptrCast(rows.ptr);
        const n = s.groups;
        if (!(n >= 0 and n <= @as(f64, @floatFromInt((rows.len - width) / 2)) and @floor(n) == n)) return false;
        const end = width + 2 * @as(usize, @intFromFloat(n));
        s.due = s.estimate(data[0], data[1]);
        if (purchase) s.buy(data[0], @ptrCast(rows[width..end]));
        rows = rows[end..];
    }
    return true;
}

pub fn quote(data: []f64) bool {
    return run(data, false);
}
pub fn apply(data: []f64) bool {
    return run(data, true);
}

test "a quote does not debit households and the later purchase respects both savings and stock" {
    try std.testing.expectEqual(19, @sizeOf(Site) / 8);
    var data = [_]f64{
        0.25,  365,
        1,     1,
        2400,  2400,
        36500, 0,
        1,     0,
        2,     4,
        2,     0.7,
        3,     7,
        1,     2,
        2,     0,
        0,     12,
        10,    8,
        0,
    };
    try std.testing.expect(quote(data[0..0]) and apply(data[0..0]));
    try std.testing.expect(!quote(data[0..24]));
    const s: *Site = @ptrCast(&data[2]);
    try std.testing.expect(quote(&data));
    try std.testing.expectEqual(0.75, s.due);
    try std.testing.expectEqual(0.7, s.condition);
    try std.testing.expectEqual(12, data[21]);
    try std.testing.expect(apply(&data));
    try std.testing.expectEqual(0.5, 3 - s.held);
    try std.testing.expectEqual(7.5, s.used);
    try std.testing.expectEqual(2, s.works);
    try std.testing.expectEqual(3, s.orders);
    try std.testing.expectEqual(11.8, data[21]);
    try std.testing.expectEqual(7.2, data[23]);
    s.opening = 1;
    try std.testing.expect(quote(&data));
    try std.testing.expectEqual(0, s.due);
}
