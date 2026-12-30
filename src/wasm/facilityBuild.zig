const std = @import("std");

// mode=0: quote every active slot at one site. mode=1: close one
// purchase before the next buyer sees the changed collateral and facilities.
const header = 14;
const width = 17;
const prices = [_]f64{ 1, 2.1, 0.55, 1.6, 2.2 };

fn quote(data: []f64) bool {
    if ((data.len - header) % width != 0) return false;
    const blocked = data[1] != 0 or data[2] > 0.25 or data[3] >= 65 or data[4] != 0 or data[5] < 1 or (data[6] != 0 and data[7] != 0);
    const rate = @import("construction.zig").workRate(data[8], data[9], data[10], data[11], data[12], data[13]);
    var i: usize = header;
    while (i < data.len) : (i += width) {
        const p = data[i..][0..width];
        p[16] = 0;
        if (blocked) continue;
        if (std.math.isNan(p[3])) {
            var value: f64 = 0;
            for (prices, 0..) |price, j| value += p[4 + j] * price;
            p[3] = 0.2 * value / 6.7;
        }
        p[14] = @min(rate, @max(0, p[1] - p[2]));
        p[15] = p[3] * p[14] / p[1];
        p[16] = if (p[0] == -1 or p[0] == -4) 1 else if (p[0] == -2) 2 else 3;
    }
    return true;
}

fn close(data: []f64) bool {
    if (data.len != header + width) return false;
    const p = data[header..][0..width];
    const target = p[0];
    p[16] = 0;
    if (p[13] != 0 and data[9] == 0) {
        p[16] = -1;
        return true;
    }
    p[2] += p[14] * data[1];
    if (!(p[2] >= 0.99 * p[1])) return true;
    if (target == -2) {
        const installed = if (!std.math.isNan(data[2])) data[2] else if (data[3] != 0) 100 else @max(0.02, data[4] / 1000);
        data[2] = installed + p[11];
        data[5] += 1;
        p[16] = 1;
    } else if (target == -1) {
        data[6] += p[10];
        data[7] += 1;
        p[16] = 2;
    } else if (target == -4) {
        data[8] += 1;
        p[16] = 3;
    } else if (p[12] != 0) {
        data[9] += p[12];
        p[16] = 4;
    } else if (target < 5) {
        data[10] += 1;
        data[11] += 0.1 * (p[3] * (1 - p[9]));
        p[16] = 5;
    } else {
        data[10] = 1;
        p[16] = if (target == 5) 6 else 7;
    }
    return true;
}

pub fn run(data: []f64) bool {
    if (data.len == 0) return true;
    if (data.len < header) return false;
    if (data[0] == 0) return quote(data);
    if (data[0] == 1) return close(data);
    return false;
}

test "legacy design, partial payment and 99 percent completion" {
    var data = @as([header + width]f64, @splat(0));
    data[5] = 1;
    const p = data[header..];
    p[0] = -1;
    p[1] = 10;
    p[2] = 9;
    p[3] = std.math.nan(f64);
    p[4] = 67;
    p[10] = 500;
    data[13] = 1;
    try std.testing.expect(run(&data));
    try std.testing.expectEqual(2.0, p[3]);
    try std.testing.expectEqual(0.2, p[15]);
    data[0] = 1;
    data[1] = 0.89;
    try std.testing.expect(run(&data));
    try std.testing.expectEqual(0.0, p[16]);
    p[2] = 9;
    data[1] = 0.90;
    try std.testing.expect(run(&data));
    try std.testing.expectEqual(2.0, p[16]);
    try std.testing.expectEqual(500.0, data[6]);
    try std.testing.expect(!run(data[0 .. data.len - 1]));
}
