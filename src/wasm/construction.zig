// Keep the order of operations shared by facilities, factories and public works.
pub fn workRate(force: f64, unemployment: f64, vacancy: f64, wage: f64, capital: f64, coverage: f64) f64 {
    const scarcity = if (force != 0) @max(0, 1 - unemployment / 0.02) else 0;
    const tightness = scarcity * (0.3 + 0.7 * @min(1, vacancy / 0.15));
    const scale = @max(1, wage * @max(1, force));
    const support = capital / (capital + scale * 0.3);
    return (1 - 0.4 * tightness) * (1 + 0.35 * support) * (0.8 + 0.2 * coverage);
}

const std = @import("std");

pub fn units(cost: *const [5]f64) f64 {
    const prices = [_]f64{ 1, 2.1, 0.55, 1.6, 2.2 };
    var value: f64 = 0;
    for (prices, cost) |price, quantity| value += quantity * price;
    return 0.2 * value / 6.7;
}

const Job = extern struct {
    months: f64,
    progress: f64,
    material: f64,
    standing: f64,
    cost: [5]f64,
    work: f64,
    order: f64,
};

pub fn quote(data: []f64) bool {
    const width = @sizeOf(Job) / 8;
    var rest = data;
    while (rest.len != 0) {
        if (rest.len < 7) return false;
        const n = rest[0];
        if (!(n > 0 and n <= @as(f64, @floatFromInt((rest.len - 7) / width))) or @floor(n) != n) return false;
        const rate = workRate(rest[1], rest[2], rest[3], rest[4], rest[5], rest[6]);
        const end = 7 + width * @as(usize, @intFromFloat(n));
        const jobs: []Job = @ptrCast(rest[7..end]);
        for (jobs) |*j| {
            if (!(j.months > 0)) return false;
            const quantity = if (std.math.isNan(j.material)) units(&j.cost) else j.material;
            j.work = @min(rate, @max(0, j.months - j.progress));
            j.order = quantity * (1 - j.standing) * j.work / j.months;
        }
        rest = rest[end..];
    }
    return true;
}

test "quote a legacy design and a partially standing factory at one site" {
    var data: [7 + 2 * 11]f64 = @splat(0);
    data[0] = 2;
    data[6] = 1;
    data[7] = 4;
    data[8] = 3.5;
    data[9] = std.math.nan(f64);
    data[11] = 67;
    data[18] = 2;
    data[20] = 8;
    data[21] = 0.25;
    try std.testing.expect(quote(&data));
    try std.testing.expectEqual(0.5, data[16]);
    try std.testing.expectEqual(0.25, data[17]);
    try std.testing.expectEqual(3, data[28]);
    try std.testing.expect(!quote(data[0..28]));
    data[0] = 0.5;
    try std.testing.expect(!quote(&data));
}
