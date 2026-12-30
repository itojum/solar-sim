// Market rows carry opening ownership, aggregate quantities and actual
// recipe lots. Local daily meters never enter the pool a second time.
const std = @import("std");
const Goods = [40]f64;
const Market = extern struct {
    minimum: f64,
    food: f64,
    population: f64,
    sites: f64,
    lots: f64,
    pilot: f64,
    household: f64,
    essential: f64,
    nutrient: f64,
    private: f64,
    arms: f64,
    works: f64,
    delivered: f64,
    civil: f64,
    grant: f64,
    works_total: f64,
    oxygen: f64,
    air: f64,
    used_air: f64,
    returned: f64,
    rations: f64,
    margin: f64,
    opening: Goods,
    power: Goods,
    capacity: Goods,
    stock: Goods,
    made: Goods,
    used: Goods,
    spoiled: Goods,
    target: Goods,
    plan: Goods,
    available: Goods,
    trend: Goods,
    forecast: Goods,
    unpaid: Goods,
    free: [5]f64,
};
const Site = extern struct {
    population: f64,
    rations: f64,
    warrant: f64,
    arms: f64,
    works: f64,
    share_works: f64,
    air: f64,
    household: f64,
    essential: f64,
    nutrient: f64,
    private: f64,
    orders: f64,
    grant: f64,
    used_air: f64,
    returned: f64,
    margin: f64,
    stock: Goods,
    used: Goods,
    inputs: Goods,
    fraction: Goods,
    power: Goods,
    made: Goods,
    spoiled: Goods,
    target: Goods,
    plan: Goods,
    available: Goods,
    trend: Goods,
    forecast: Goods,
    unpaid: Goods,
    reserves: [5]f64,
    address: f64,
    held: f64,
    reserve_address: f64,
};
const Lot = extern struct { output: f64, item: f64, units: f64 };
fn count(n: f64, max: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(max)) and @floor(n) == n)) return null;
    return @intFromFloat(n);
}
pub fn distribute(data: []f64) bool {
    const head = @sizeOf(Market) / 8;
    const width = @sizeOf(Site) / 8;
    if (data.len < head) return false;
    const m: *const Market = @ptrCast(data.ptr);
    const food = count(m.food, 39) orelse return false;
    const num = count(m.lots, (data.len - head) / 3) orelse return false;
    const lots: []const Lot = @ptrCast(data[head..][0 .. 3 * num]);
    var rest = data[head + 3 * num ..];
    const pilots = count(m.pilot, rest.len) orelse return false;
    const orders = rest[0..pilots];
    rest = rest[pilots..];
    const stride = width + num + pilots;
    const sites = count(m.sites, rest.len / stride) orelse return false;
    if (sites * stride != rest.len or !(m.population > 0)) return false;
    for (0..sites) |_| {
        const s: *Site = @ptrCast(rest.ptr);
        const stock = if (s.address == 0) &s.stock else @import("state.zig").row(s.address) orelse return false;
        const held = if (s.held == 0) s.stock[0..5] else @import("state.zig").resources(s.held) orelse return false;
        const reserves = if (s.reserve_address == 0) &s.reserves else @import("state.zig").resources(s.reserve_address) orelse return false;
        const volumes = rest[width..][0..num];
        const pilot = rest[width + num ..][0..pilots];
        rest = rest[stride..];
        const share = s.population / m.population;
        s.margin = m.margin * share;
        for (pilot, orders) |*v, units| v.* = units * share;
        for (0..5) |i| {
            const draw = @max(0, m.opening[i] - m.stock[i]);
            const exposed = @max(0, held[i] - reserves[i] * m.minimum);
            const ordinary = if (m.free[i] != 0) @min(1, draw / m.free[i]) * exposed else 0;
            const emergency = if (draw > m.free[i] and m.opening[i] > m.free[i])
                ((draw - m.free[i]) / (m.opening[i] - m.free[i])) * (held[i] - exposed)
            else
                0;
            const drawn = ordinary + emergency;
            held[i] = @max(0, held[i] - drawn);
            // The five life-support balances come from the daily meters.
            stock[i] = held[i];
            s.used[i] += drawn;
        }
        @memset(s.inputs[5..], 0);
        for (lots, volumes) |lot, *volume| {
            const out = count(lot.output, 39) orelse return false;
            const item = count(lot.item, 39) orelse return false;
            volume.* = 0;
            if (out == 1 and item < 5) continue;
            const part = if (out >= 5 and m.capacity[out] != 0) s.fraction[out] else share;
            const ratio = if (item == 2 and out >= 15 and m.power[out] != 0) s.power[out] / m.power[out] else 1;
            volume.* = lot.units * part * ratio;
            if (volume.* > 0) s.inputs[item] += volume.*;
        }
        for (0..40) |i| {
            s.trend[i] = m.trend[i] * share;
            s.forecast[i] = m.forecast[i] * share;
            s.unpaid[i] = m.unpaid[i] * share;
            if (i < 5) continue;
            const fraction = s.fraction[i];
            const made = m.made[i] * fraction;
            const pool = m.opening[i] + m.made[i];
            const portion = if (pool > 0) (stock[i] + made) / pool else share;
            stock[i] = m.stock[i] * portion;
            s.made[i] = made;
            s.used[i] = @max(0, m.used[i] - (if (i == food) m.rations else 0)) * portion + (if (i == food) s.rations else 0);
            s.spoiled[i] = m.spoiled[i] * portion;
            s.target[i] = m.target[i] * share;
            s.plan[i] = m.plan[i] * fraction;
            s.available[i] = m.available[i] * fraction;
        }
        s.household = m.household * share;
        s.essential = m.essential * share;
        s.nutrient = m.nutrient * share;
        s.private = m.private * share;
        s.orders = 0;
        s.grant = 0;
        if (s.warrant != 0) {
            const civil = if (m.works != 0) (m.civil * s.works) / m.works else 0;
            s.grant = @min(s.works - civil, if (m.works_total != 0) m.grant * s.share_works / m.works_total else 0);
            s.arms = if (m.arms != 0) (m.delivered * s.arms) / m.arms else 0;
            s.works = civil;
            s.orders = s.arms + civil;
        }
        s.air = if (m.oxygen != 0) (m.air * s.air) / m.oxygen else 0;
        s.used_air = m.used_air * share;
        s.returned = m.returned * share;
    }
    return true;
}

test "distribution preserves daily inputs, exposes protected lots only in emergencies and assigns production by capacity" {
    var data: [1095]f64 = @splat(0);
    const m: *Market = @ptrCast(&data);
    m.minimum = 0.5;
    m.food = 31;
    m.population = 100;
    m.sites = 1;
    m.lots = 1;
    m.free[0] = 6;
    m.opening[0] = 10;
    m.stock[0] = 2;
    m.made[15] = 10;
    m.stock[15] = 8;
    m.capacity[15] = 1;
    m.power[15] = 0.5;
    data[547..550].* = .{ 15, 2, 8 };
    const s: *Site = @ptrCast(&data[550]);
    s.population = 50;
    s.stock[0] = 5;
    s.reserves[0] = 4;
    s.fraction[15] = 0.25;
    s.inputs[2] = 1;
    s.power[15] = 1;
    try std.testing.expect(distribute(&data));
    try std.testing.expectEqual(1, s.stock[0]);
    try std.testing.expectEqual(2.5, s.made[15]);
    try std.testing.expectEqual(2, s.stock[15]);
    try std.testing.expectEqual(5, s.inputs[2]);
    try std.testing.expect(!distribute(data[0..1094]));
}
