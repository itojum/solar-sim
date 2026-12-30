const std = @import("std");
const Goods = [40]f64;
const Book = extern struct {
    population: f64,
    industry: f64,
    capacity: f64,
    growth: f64,
    visitors: f64,
    damage: f64,
    maintenance: f64,
    energy: f64,
    merchants: f64,
    oxygen: f64,
    used_air: f64,
    welfare: f64,
    rations: f64,
    resin: f64,
    grant: f64,
    works: f64,
    arms: f64,
    demand: f64,
    graded: f64,
    resources: [5][5]f64,
    stock: Goods,
    made: Goods,
    used: Goods,
    inputs: Goods,
    target: Goods,
    trend: Goods,
    spoiled: Goods,
    price: Goods,
    cost: Goods,
    production_freight: Goods,
    freight: Goods,
    inquiries: Goods,
    netback: Goods,
    unit_cost: Goods,
    embedded: Goods,
    direct: Goods,
    quality: Goods,
    orders: Goods,
    addresses: [5]f64,
    meters: [3]f64,
};
fn index(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and @floor(v) == v and v <= @as(f64, @floatFromInt(limit)))) return null;
    return @intFromFloat(v);
}

// One call for all districts, in city order. Keep the first site's book
// as the output so that only the weight and exposed-store rows are extra.
pub fn open(data: []f64) bool {
    var rest = data;
    const width = @sizeOf(Book) / 8;
    while (rest.len > 0) {
        if (rest.len < 48) return false;
        const n = index(rest[0], rest.len / width) orelse return false;
        const facilities = index(rest[1], rest.len) orelse return false;
        const minimum = rest[2];
        @memset(rest[3..48], 0);
        const exposed = rest[3..8];
        const weights = rest[8..48];
        rest = rest[48..];
        const stride = width + facilities;
        if (n == 0 or n > rest.len / stride) return false;
        var all = std.mem.zeroes(Book);
        all.resin = std.math.inf(f64);
        @memset(&all.quality, 1);
        for (0..n) |j| all.population += rest[j * stride];
        if (!(all.population > 0)) return false;
        for (0..n) |j| {
            const row = rest[j * stride ..][0..stride];
            const s: *const Book = @ptrCast(row.ptr);
            var fields: [5]*const Goods = .{ &s.stock, &s.price, &s.unit_cost, &s.embedded, &s.direct };
            for (s.addresses, &fields) |address, *field| {
                if (address != 0) field.* = @import("state.zig").row(address) orelse return false;
            }
            const stock, const price, const unit_cost, const embedded, const direct = fields;
            const share = s.population / all.population;
            all.industry += s.industry;
            all.capacity += s.capacity;
            all.growth += s.growth;
            all.visitors += s.visitors;
            all.damage += s.damage * share;
            all.maintenance += s.maintenance * share;
            all.energy += s.energy;
            all.merchants += s.merchants;
            all.oxygen += s.oxygen;
            all.used_air += s.used_air;
            all.welfare += s.welfare * share;
            all.rations += s.rations;
            all.resin = @min(all.resin, s.resin);
            all.grant += s.grant;
            all.works += s.works;
            all.arms += s.arms;
            all.demand += s.demand;
            var meters: [5]*const [5]f64 = undefined;
            for (&s.resources, &meters, 0..) |*fallback, *source, k| {
                source.* = if (k < s.meters.len and s.meters[k] != 0)
                    @import("state.zig").resources(s.meters[k]) orelse return false
                else
                    fallback;
            }
            for (&all.resources, meters) |*dest, source| for (dest, source) |*v, x| {
                v.* += x;
            };
            for (exposed, 0..) |*v, k| v.* += @max(0, meters[0][k] - meters[1][k] * minimum);
            if (j != 0) for (rest[width..stride], row[width..]) |*v, x| {
                v.* += x;
            };
            for (0..40) |i| {
                const amount = stock[i];
                all.stock[i] += amount;
                all.made[i] += s.made[i];
                all.used[i] += s.used[i];
                all.inputs[i] += s.inputs[i];
                all.target[i] += s.target[i];
                all.trend[i] += s.trend[i];
                all.spoiled[i] += s.spoiled[i];
                all.price[i] += price[i] * share;
                all.cost[i] += s.cost[i] * share;
                all.production_freight[i] += s.production_freight[i] * share;
                all.freight[i] += s.freight[i] * share;
                all.inquiries[i] += s.inquiries[i];
                all.netback[i] += s.inquiries[i] * s.netback[i];
                all.orders[i] += s.orders[i];
                if (amount <= 0 and all.stock[i] > 0) continue;
                if (amount > 0 and all.stock[i] == amount) weights[i] = 0;
                const part = if (amount > 0) amount else share;
                weights[i] += part;
                const k = part / weights[i];
                all.unit_cost[i] += (unit_cost[i] - all.unit_cost[i]) * k;
                all.embedded[i] += (embedded[i] - all.embedded[i]) * k;
                all.direct[i] += (direct[i] - all.direct[i]) * k;
                if (s.graded != 0 or all.graded != 0) {
                    all.graded = 1;
                    all.quality[i] += (s.quality[i] - all.quality[i]) * k;
                }
            }
        }
        for (&all.netback, all.inquiries) |*price, q| if (q != 0) {
            price.* /= q;
        };
        const result: *Book = @ptrCast(rest.ptr);
        result.* = all;
        rest = rest[n * stride ..];
    }
    return true;
}

test "a real lot supersedes population weights, later empty stores cannot change its grade" {
    var d: [48 + 3 * 773]f64 = @splat(0);
    d[0..3].* = .{ 3, 1, 0.5 };
    for (0..3) |j| {
        const s: *Book = @ptrCast(&d[48 + j * 773]);
        s.population = 1;
        s.unit_cost[1] = @floatFromInt(j);
        s.resources[0][0] = 5;
        s.resources[1][0] = 4;
        d[48 + j * 773 + 772] = 1;
        if (j == 1) {
            s.stock[1] = 9;
            s.graded = 1;
            s.quality[1] = 3;
        }
    }
    try std.testing.expect(open(&d));
    const s: *const Book = @ptrCast(&d[48]);
    try std.testing.expectEqual(1, s.unit_cost[1]);
    try std.testing.expectEqual(3, s.quality[1]);
    try std.testing.expectEqual(9, d[3]);
    try std.testing.expectEqual(3, d[48 + 772]);
    try std.testing.expect(!open(d[0 .. d.len - 1]));
}
