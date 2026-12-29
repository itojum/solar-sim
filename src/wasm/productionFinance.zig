const std = @import("std");

fn size(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(max))) or @floor(v) != v) return null;
    return @intFromFloat(v);
}

// Offsets are relative to each section. Only businesses present in both
// phases need links. Keep the proceeds and outstanding principal distinct.
fn forward(cargo: []const f64, suppliers: []f64, links: []const f64) bool {
    if (links.len % 2 != 0) return false;
    var k: usize = 0;
    while (k < links.len) : (k += 2) {
        const src = size(links[k], cargo.len) orelse return false;
        const dst = size(links[k + 1], suppliers.len) orelse return false;
        if (src == cargo.len or dst == suppliers.len) return false;
        suppliers[dst] = cargo[src];
    }
    return true;
}

pub fn prepare(data: []f64) bool {
    if (data.len < 3) return false;
    var tail = data[3..];
    var sections: [3][]f64 = undefined;
    for (&sections, data[0..3]) |*section, len| {
        const n = size(len, tail.len) orelse return false;
        section.* = tail[0..n];
        tail = tail[n..];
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
