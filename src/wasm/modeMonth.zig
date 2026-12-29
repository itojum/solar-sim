const std = @import("std");

const Operator = extern struct {
    mode: f64, // in: eligible; out: unset, standard, or low power
    reserves: f64,
    payroll: f64,
    result: f64,
    sales: f64,
    caution: f64,
    horizon: f64,
    public_good: f64,
};

fn shortage(stock: f64, target: f64) f64 {
    return if (target > 0) std.math.clamp(1 - stock / target, 0, 1) else 0;
}

pub fn review(data: []f64) bool {
    const stride = @sizeOf(Operator) / 8;
    var rows = data;
    while (rows.len != 0) {
        if (rows.len < 5) return false;
        const n = rows[0];
        if (!(n > 0 and n <= @as(f64, @floatFromInt((rows.len - 5) / stride)) and @floor(n) == n)) return false;
        const energy = shortage(rows[1], rows[2]);
        const demand = shortage(rows[3], rows[4]);
        const end = 5 + @as(usize, @intFromFloat(n)) * stride;
        const lots: []Operator = @ptrCast(rows[5..end]);
        for (lots) |*l| {
            if (l.mode == 0) continue;
            const cash = shortage(l.reserves, 6 * l.payroll);
            const margin = l.result / @max(1e-9, l.sales, @abs(l.result));
            const saving = 25 + 75 * energy + l.caution * cash + (100 - l.horizon) * @max(0, -margin);
            const volume = 40 + 60 * @max(0, margin) + (l.horizon + 0.2 * (l.public_good - 50)) * demand;
            l.mode = if (0.15 * saving > 0.2 * volume) 2 else 1;
        }
        rows = rows[end..];
    }
    return true;
}

test "inactive rights clear and each factory values its own stock" {
    var data = [_]f64{
        2,  0,  10, 1,  1,
        1,  0,  0,  0,  0,
        50, 50, 50, 0,  0,
        0,  0,  0,  50, 50,
        50, 2,  0,  10, 0,
        1,  1,  0,  0,  0,
        0,  50, 50, 50, 1,
        0,  1,  0,  0,  50,
        50, 50,
    };
    try std.testing.expect(!review(data[0..20]));
    try std.testing.expect(review(&data));
    try std.testing.expect(data[5] == 2 and data[13] == 0);
    try std.testing.expect(data[26] == 1 and data[34] == 2);
}
