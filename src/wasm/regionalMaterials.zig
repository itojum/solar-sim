const std = @import("std");
const Lot = extern struct { held: f64, repairs: f64, works: f64, homes: f64 };
fn fraction(stock: *f64, amount: f64) f64 {
    if (amount == 0) return 0;
    const sold = @min(stock.*, amount);
    stock.* -= sold;
    return sold / amount;
}

// Only the spending limit changes before work. Cancelled orders do not
// draw materials. Priority is repairs, public works, then private homes.
pub fn reserve(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % 4 != 0) return false;
    const lots: []Lot = @ptrCast(data[1..]);
    var stock: f64 = 0;
    var repairs: f64 = 0;
    var homes: f64 = 0;
    var short = false;
    for (lots) |s| {
        stock += s.held;
        repairs += s.repairs;
        homes += s.homes;
        short = short or s.held < s.repairs + s.works + s.homes;
    }
    const works = data[0];
    data[0] = 0;
    if (!short or stock == 0) return true;
    const first = fraction(&stock, repairs);
    const second = fraction(&stock, works);
    const last = fraction(&stock, homes);
    data[0] = 1;
    for (lots) |*s| s.repairs = s.repairs * first + s.works * second + s.homes * last;
    return true;
}

const Draw = extern struct { held: f64, used: f64, limit: f64, remaining: f64 };
pub fn settle(data: []f64) bool {
    if (data.len % 4 != 0) return false;
    const rows: []Draw = @ptrCast(data);
    var missing: f64 = 0;
    var spare: f64 = 0;
    for (rows) |*r| {
        const spent = @max(0, r.limit - r.remaining);
        const local = @min(r.held, spent);
        r.held -= local;
        r.used += local;
        missing += spent - local;
        spare += r.held;
    }
    if (missing > 0 and spare > 0) {
        const share = @min(1, missing / spare);
        for (rows) |*r| {
            const drawn = r.held * share;
            r.held -= drawn;
            r.used += drawn;
        }
    }
    return true;
}
test "a cancelled order returns to its own warehouse, a remote repair is drawn from real surplus" {
    var r = [_]f64{ 4, 0, 2, 4, 2, 6, 0, 0, 0 };
    try std.testing.expect(reserve(&r));
    try std.testing.expectEqual(1, r[0]);
    try std.testing.expectEqual(6, r[2]);
    var bills = [_]f64{ 0, 0, r[2], 4, 6, 1, r[6], 0 };
    try std.testing.expect(settle(&bills));
    try std.testing.expectEqual(4, bills[4]);
    try std.testing.expectEqual(3, bills[5]);
    try std.testing.expect(!reserve(&bills));
    try std.testing.expect(!settle(&r));
}
