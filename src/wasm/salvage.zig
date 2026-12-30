const std = @import("std");
// Preserve the monthly rotation, including a blocked or pending site's
// turn: never try the next abandoned port on an unsuccessful inspection.
pub fn select(data: []f64) bool {
    if (data.len < 3) return false;
    var rest = data[3..];
    var count: usize = 0;
    while (rest.len > 0) {
        if (rest.len < 5) return false;
        const size = rest[4];
        if (!(size >= 0 and size <= @as(f64, @floatFromInt(rest.len - 5)) and size == @floor(size))) return false;
        const n: usize = @intFromFloat(size);
        var eligible = rest[1] > 0 or rest[2] != 0;
        for (rest[5..][0..n]) |stock| if (stock > 0) {
            eligible = true;
            break;
        };
        if (eligible) {
            data[3 + count] = if (rest[3] != 0) -1 else rest[0];
            count += 1;
        }
        rest = rest[5 + n ..];
    }
    const month = @floor((data[0] - data[1]) / 30);
    data[2] = -1;
    if (count > 0 and std.math.isFinite(month)) {
        const slot = @rem(month, @as(f64, @floatFromInt(count)));
        if (slot >= 0) data[2] = data[3 + @as(usize, @intFromFloat(slot))];
    }
    return true;
}

const Proposal = extern struct { value: f64, cost: [5]f64 };
pub fn choose(data: []f64) bool {
    if (data.len < 21 or (data.len - 21) % 6 != 0) return false;
    const condition = data[0];
    const days = data[1];
    const year = data[2];
    const stock = data[3..8];
    const reserve = data[8..13];
    const price = data[13..18];
    const proposals: []Proposal = @ptrCast(data[21..]);
    var best: f64 = 0;
    data[18] = -1;
    for (proposals, 0..) |*row, i| {
        row.cost[3] += 0.15;
        row.cost[2] += 1.5;
        var expense: f64 = 0;
        for (row.cost, price) |c, v| expense += c * v;
        const gain = row.value * condition / (1 + days / year) - expense;
        if (!(gain > best)) continue;
        for (row.cost, stock, reserve, 0..) |c, s, r, k| {
            const safety = if (k == 1 or k == 4) 0.55 * r else 0;
            if (!(c >= 0 and s >= c + safety and s - c >= 0.25 * r)) break;
        } else {
            best = gain;
            data[18] = @floatFromInt(i);
            data[19] = expense;
            data[20] = gain;
        }
    }
    return true;
}
test "do not rotate past a blockade or lose a site with only fixtures" {
    var row = [_]f64{ 90, 0, 0, 2, 0, 1, 1, 0, 4, 0, 0, 0, 2, 0, 1 };
    try std.testing.expect(select(&row));
    try std.testing.expectEqual(@as(f64, 4), row[2]);
}
test "keep reserve and break equal returns by the first offered task" {
    var x = [_]f64{ 1, 0, 365, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 1, 1, 1, 1, 1, 0, 0, 0, 100, 0, 0, 0, 0, 5, 10, 0, 0, 0, 0, 1, 10, 0, 0, 0, 0, 1 };
    try std.testing.expect(choose(&x));
    try std.testing.expectEqual(@as(f64, 1), x[18]);
    try std.testing.expectEqual(@as(f64, 2.65), x[19]);
}
