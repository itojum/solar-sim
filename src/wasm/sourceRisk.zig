const std = @import("std");

fn size(x: f64, n: usize) ?usize {
    if (!(x >= 0 and x <= @as(f64, @floatFromInt(n))) or @floor(x) != x) return null;
    return @intFromFloat(x);
}

const Supplier = extern struct {
    item: f64,
    trust: f64,
    supplied: f64,
    premium: f64,
};
const Delivery = extern struct { slot: f64, quantity: f64 };
fn discount(exposure: f64, trust: f64) f64 {
    return exposure * @max(0, 1 - @max(0, trust) / 60);
}

// A slot represents one observed supplier and item. The two national
// totals include periods with an empty volume map, but never a legacy
// period that has no volume records. Preserve the closing order of sums.
pub fn risk(data: []f64) bool {
    if (data.len < 1) return false;
    const goods = size(data[0], data.len) orelse return false;
    if (goods == 0) {
        // A diagnostic may change diplomatic relations while keeping an
        // open book. Reprice that pair without rereading the trade window.
        if ((data.len - 1) % 3 != 0) return false;
        const rows: [][3]f64 = @ptrCast(data[1..]);
        for (rows) |*r| r[2] = discount(r[0], r[1]);
        return true;
    }
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < 3) return false;
        const header = rest[0..3];
        rest = rest[3..];
        if (goods > rest.len / 2) return false;
        const used = rest[0..goods];
        const incoming = rest[goods..][0..goods];
        @memset(used, 0);
        @memset(incoming, 0);
        rest = rest[2 * goods ..];
        const periods = size(header[0], rest.len / (2 * goods)) orelse return false;
        for (0..periods) |_| {
            for (used, incoming, 0..) |*u, *m, i| {
                u.* += rest[i];
                m.* += rest[goods + i];
            }
            rest = rest[2 * goods ..];
        }
        const n = size(header[1], rest.len / 4) orelse return false;
        if (n == 0) return false;
        const sellers: []Supplier = @ptrCast(rest[0 .. 4 * n]);
        for (sellers) |*s| s.supplied = 0;
        rest = rest[4 * n ..];
        const count = size(header[2], rest.len / 2) orelse return false;
        const deliveries: []Delivery = @ptrCast(rest[0 .. 2 * count]);
        rest = rest[2 * count ..];
        for (deliveries) |d| {
            const i = size(d.slot, n - 1) orelse return false;
            sellers[i].supplied += d.quantity;
        }
        for (sellers) |*s| {
            const i = size(s.item, goods - 1) orelse return false;
            const imports = incoming[i];
            const share = if (imports != 0) s.supplied / imports else 0;
            const exposure = if (share > 0.6) 0.2 * (share - 0.6) * (imports / @max(used[i], imports)) else 0;
            s.supplied = exposure;
            s.premium = discount(exposure, s.trust);
        }
    }
    return true;
}

test "one trade window aggregates repeated shipments and excludes a 60 percent share" {
    var data = [_]f64{
        2,
        2,
        3,
        5,
        99,
        99,
        99,
        99,
        100,
        5,
        30,
        5,
        100,
        5,
        70,
        5,
        0,
        30,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        30,
        0,
        60,
        1,
        10,
        2,
        5,
        2,
        1,
    };
    try std.testing.expect(risk(&data));
    try std.testing.expectApproxEqAbs(@as(f64, 0.03), data[18], 1e-15);
    try std.testing.expectApproxEqAbs(@as(f64, 0.015), data[19], 1e-15);
    try std.testing.expectEqual(0, data[23]);
    try std.testing.expectEqual(0, data[27]);
    try std.testing.expect(!risk(data[0 .. data.len - 1]));
    data[28] = 3;
    try std.testing.expect(!risk(&data));
}

test "trust repricing is clamped and cannot consume truncated inputs" {
    var data = [_]f64{ 0, 0.07, -1, 0, 0.07, 60, 9, 0.07, 15, 0 };
    try std.testing.expect(risk(&data));
    try std.testing.expectEqual(0.07, data[3]);
    try std.testing.expectEqual(0, data[6]);
    try std.testing.expectEqual(@as(f64, 0.07) * 0.75, data[9]);
    try std.testing.expect(!risk(data[0..9]));
}
