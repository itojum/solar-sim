const std = @import("std");

fn size(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(max))) or @floor(v) != v) return null;
    return @intFromFloat(v);
}

// Offsets are relative to each section. Only businesses present in both
// phases need links. Keep the proceeds and outstanding principal distinct.
fn forward(source: []const f64, target: []f64, links: []const f64) bool {
    if (links.len % 2 != 0) return false;
    var k: usize = 0;
    while (k < links.len) : (k += 2) {
        const src = size(links[k], source.len) orelse return false;
        const dst = size(links[k + 1], target.len) orelse return false;
        if (src == source.len or dst == target.len) return false;
        target[dst] = source[src];
    }
    return true;
}

pub fn run(data: []f64, comptime opening: bool) bool {
    if (data.len < 3) return false;
    var tail = data[3..];
    var sections: [3][]f64 = undefined;
    for (&sections, data[0..3]) |*section, len| {
        const n = size(len, tail.len) orelse return false;
        section.* = tail[0..n];
        tail = tail[n..];
    }
    if (!opening) {
        const environment, const grants, const payroll = sections;
        return @import("environmentMonth.zig").close(environment) and
            @import("subsidyMonth.zig").close(grants) and
            forward(grants, payroll, tail) and
            @import("inventoryPayroll.zig").close(payroll);
    }
    const cargo, const suppliers, const costs = sections;
    return @import("cargoFunds.zig").fund(cargo) and
        forward(cargo, suppliers, tail) and
        @import("processingFunds.zig").fund(suppliers) and
        @import("basicCosts.zig").cost(costs);
}

test "processing sees the post-loan reserves and borrowing of its own supplier" {
    var out = [_]f64{ 0, 0, 3 };
    try std.testing.expect(forward(&.{ 8, 2, 5 }, &out, &.{ 2, 0, 1, 1 }));
    try std.testing.expectEqual([3]f64{ 5, 2, 3 }, out);
    try std.testing.expect(!forward(&.{1}, &out, &.{ 1, 0 }));
    try std.testing.expect(!forward(&.{1}, &out, &.{ 0, 3 }));
    try std.testing.expect(!forward(&.{1}, &out, &.{ 0, 0.5 }));
    try std.testing.expect(!forward(&.{1}, &out, &.{0}));
}

test "empty production phases need no links and malformed section bounds are rejected" {
    inline for (.{ true, false }) |opening| {
        var data = [_]f64{ 0, 0, 0, 0, 0 };
        try std.testing.expect(run(data[0..3], opening));
        try std.testing.expect(!run(data[0..2], opening));
        try std.testing.expect(!run(&data, opening));
        data[1] = 3;
        try std.testing.expect(!run(&data, opening));
        data[1] = std.math.nan(f64);
        try std.testing.expect(!run(&data, opening));
    }
}
