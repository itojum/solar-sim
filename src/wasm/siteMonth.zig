const std = @import("std");
const home = @import("homeUpkeep.zig");
const site = @import("siteUpkeep.zig");
const material = @import("regionalMaterials.zig");

fn index(v: f64, n: usize) ?usize {
    if (!(v >= 0 and v < @as(f64, @floatFromInt(n)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}

fn take(rest: *[]f64, len: f64) ?[]f64 {
    const n = index(len, rest.len + 1) orelse return null;
    const part = rest.*[0..n];
    rest.* = rest.*[n..];
    return part;
}

// Each district provides three offsets per site and the requested public
// works. Preserve the pre-allocation stock and assigned limit for settlement.
fn reserve(assets: []f64, housing: []f64, extra: []f64) bool {
    if (!site.quote(assets) or !home.quote(housing)) return false;
    var rest = extra;
    while (rest.len > 0) {
        const n = index(rest[0], rest.len / 7 + 1) orelse return false;
        if (n == 0 or rest.len < 2 + 7 * n) return false;
        const offsets: [][3]f64 = @ptrCast(rest[1..][0 .. n * 3]);
        const book = rest[1 + n * 3 ..][0 .. 1 + 4 * n];
        const rows: [][4]f64 = @ptrCast(book[1..]);
        for (offsets, rows) |r, *lot| {
            lot[0] = assets[index(r[0], assets.len) orelse return false];
            lot[1] = assets[index(r[1], assets.len) orelse return false];
            lot[3] = housing[index(r[2], housing.len) orelse return false];
        }
        if (!material.reserve(book)) return false;
        if (book[0] != 0) for (offsets, rows) |r, lot| {
            assets[@intFromFloat(r[0])] = lot[1];
        };
        rest = rest[2 + 7 * n ..];
    }
    return site.apply(assets);
}

fn settle(housing: []f64, extra: []f64) bool {
    if (!home.apply(housing)) return false;
    var rest = extra;
    while (rest.len > 0) {
        const n = index(rest[0], rest.len / 6 + 1) orelse return false;
        if (n == 0 or rest.len < 1 + 6 * n) return false;
        const offsets: [][2]f64 = @ptrCast(rest[1..][0 .. 2 * n]);
        const book = rest[1 + 2 * n ..][0 .. 4 * n];
        const rows: [][4]f64 = @ptrCast(book);
        for (offsets, rows) |r, *lot| {
            lot[3] = housing[index(r[0], housing.len) orelse return false];
            _ = index(r[1], housing.len) orelse return false;
        }
        if (!material.settle(book)) return false;
        for (offsets, rows) |r, lot| {
            housing[@intFromFloat(r[0])] = lot[0];
            housing[@intFromFloat(r[1])] = lot[1];
        }
        rest = rest[1 + 6 * n ..];
    }
    return true;
}

pub fn run(data: []f64, comptime kind: usize) bool {
    if (data.len < 2) return false;
    var rest = data[2..];
    const first = take(&rest, data[0]) orelse return false;
    const second = take(&rest, data[1]) orelse return false;
    switch (kind) {
        247 => return reserve(first, second, rest),
        248 => return rest.len == 0 and settle(first, second),
        249 => {
            if (!@import("reclaimMonth.zig").close(second) or rest.len % 2 != 0) return false;
            const links: [][2]f64 = @ptrCast(rest);
            for (links) |link| {
                const src = index(link[0], second.len) orelse return false;
                const dst = index(link[1], first.len) orelse return false;
                first[dst] = second[src];
            }
            return @import("academyClose.zig").close(first);
        },
        else => unreachable,
    }
}

test "reject truncated warehouse lists and energy links outside a site" {
    var row = [_]f64{ 0, 0, 1 };
    try std.testing.expect(!run(&row, 247));
    row[1] = 1;
    try std.testing.expect(!run(&row, 248));
    row[1] = 0;
    try std.testing.expect(!run(&row, 249));
}

pub fn develop(data: []f64) bool {
    if (data.len < 4) return false;
    var rest = data[2..];
    const works = take(&rest, data[0]) orelse return false;
    const offsets = take(&rest, data[1]) orelse return false;
    if (offsets.len % 2 != 0 or !@import("projectBuild.zig").close(works)) return false;
    const links: [][2]f64 = @ptrCast(offsets);
    for (links) |link| {
        const src = index(link[0], works.len) orelse return false;
        const dst = index(link[1], rest.len) orelse return false;
        if (dst < 2) return false;
        rest[dst] = works[src];
    }
    return run(rest, 249);
}
