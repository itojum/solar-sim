const std = @import("std");
const poor = @import("households.zig").poor;
const Group = extern struct {
    population: f64,
    wages: f64,
    support: f64,
    benefits: f64,
    dividends: f64,
    transfer: f64,
    capital: f64,
    in_kind: f64,
    cpi: f64,
    residents: f64,
    purchasing: f64,
    classify: f64,
    disposable: f64,
    cutoffs: [8]f64,
};
fn count(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(limit)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
pub fn close(data: []f64) bool {
    const width = @sizeOf(Group) / 8;
    if (data.len < 2) return false;
    const n = count(data[0], (data.len - 2) / width) orelse return false;
    const rows: []Group = @ptrCast(data[2..][0 .. n * width]);
    // One quality-adjusted reference basket per site; the four household
    // strata use the same prices. A missing opening benchmark means 100.
    var rest = data[2 + n * width ..];
    if (rest.len < 2) return false;
    const sites = count(rest[0], rest.len / 2) orelse return false;
    const items = count(rest[1], rest.len - 2) orelse return false;
    const units = rest[2..][0..items];
    rest = rest[2 + items ..];
    var start: usize = 0;
    for (0..sites) |_| {
        const stride = 2 + items * 2;
        if (rest.len < stride) return false;
        const length = count(rest[0], rows.len - start) orelse return false;
        const base = rest[1];
        var value: f64 = 0;
        for (units, 0..) |q, j| value += rest[2 + 2 * j] * q / rest[3 + 2 * j];
        const index = if (base != 0 and value > 0 and std.math.isFinite(value)) value * 100 / base else 100;
        for (rows[start..][0..length]) |*r| r.cpi = index;
        start += length;
        rest = rest[stride..];
    }
    if (start != rows.len) return false;
    for (rows) |*r| {
        r.disposable = r.wages + r.support + r.benefits + r.dividends + r.transfer + r.capital + r.in_kind;
        const floor = 0.03 * (r.cpi / 100);
        r.residents += r.population;
        if (floor > 0) r.purchasing += r.disposable / floor;
        if (r.classify == 0) continue;
        const mean = if (r.residents > 0) r.purchasing / r.residents else 0;
        for ([_]f64{ 1, 2, 4, 8 }, 0..) |level, j| {
            r.cutoffs[j] = poor(mean, level, false);
            r.cutoffs[4 + j] = poor(mean, level, true);
        }
        r.residents = 0;
        r.purchasing = 0;
    }
    // Sum each existing claim in posting order, including cross-site owners.
    const m = count(data[1], rest.len) orelse return false;
    const entries = rest[m..];
    if (entries.len % 2 != 0 or (m == 0 and entries.len > 0)) return false;
    var i: usize = 0;
    while (i < entries.len) : (i += 2) {
        const id = count(entries[i], m - 1) orelse return false;
        rest[id] += entries[i + 1];
    }
    return true;
}
test "classify, reset quarter and book the same investor twice" {
    var a: [35]f64 = @splat(0);
    a[0] = 1;
    a[1] = 1;
    a[2] = 100;
    a[3] = 3;
    a[10] = 100;
    a[13] = 1;
    a[23..30].* = .{ 1, 1, 2, 1, 3, 6, 2 };
    a[32] = 4;
    a[34] = 5;
    try std.testing.expect(close(&a));
    try std.testing.expect(a[10] == 200 and a[30] == 9 and a[11] == 0 and a[12] == 0 and a[15] > a[19]);
    a[31] = 1;
    try std.testing.expect(!close(&a));
}

// Each site's fund columns cover only the issuers held by an empty group.
// Other assets stay on their original account.
pub fn redistribute(data: []f64) bool {
    var rest = data;
    while (rest.len > 0) {
        if (rest.len < 2) return false;
        const funds = count(rest[0], rest.len) orelse return false;
        const width = 10 + funds;
        const n = count(rest[1], (rest.len - 2) / width) orelse return false;
        const rows = rest[2..][0 .. width * n];
        rest = rest[2 + width * n ..];
        var total: f64 = 0;
        for (0..n) |j| total += rows[width * j];
        if (total <= 0) continue;
        for (0..n) |i| {
            const src = rows[i * width ..][0..width];
            if (src[0] > 0) continue;
            for (0..n) |j| {
                const dst = rows[j * width ..][0..width];
                if (dst[0] <= 0) continue;
                const share = dst[0] / total;
                for (1..width) |k| dst[k] += src[k] * share;
            }
            @memset(src[1..], 0);
        }
    }
    return true;
}

test "redistribute unequal shares without moving benefits" {
    var data: [35]f64 = @splat(0);
    data[0] = 1;
    data[1] = 3;
    data[3] = 64;
    data[12] = 8;
    data[13] = 1;
    data[24] = 3;
    try std.testing.expect(redistribute(&data));
    try std.testing.expect(data[3] == 0 and data[14] == 16 and data[25] == 48 and data[34] == 6);
}
