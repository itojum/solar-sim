const std = @import("std");
const market = @import("market.zig");

const Candidate = extern struct {
    pair: market.Pair,
    first: f64,
    days: f64,
    seller: f64,
};
const Offer = extern struct {
    index: f64,
    values: [5]f64,
    days: f64,
    seller: f64,

    fn before(_: void, a: Offer, b: Offer) bool {
        const assessed = 3;
        if (a.values[assessed] != b.values[assessed]) return a.values[assessed] < b.values[assessed];
        if (a.days != b.days) return a.days < b.days;
        if (a.seller != b.seller) return a.seller < b.seller;
        return a.index < b.index;
    }
};

fn rank(offers: []Offer) void {
    if (offers.len > 1) std.mem.sortUnstable(Offer, offers, {}, Offer.before);
}

// One commodity on one surface (or one commodity's contracts). Compact
// accepted offers into the consumed input. An order boundary applies even
// if the first candidate or the entire preceding order was rejected.
pub fn quotes(data: []f64) bool {
    const width = @sizeOf(Candidate) / 8;
    if (data.len < 1 or (data.len - 1) % width != 0) return false;
    const contracts = data[0] != 0;
    const inputs: []const Candidate = @ptrCast(data[1..]);
    const offers: []Offer = @ptrCast(data[1..][0 .. inputs.len * (@sizeOf(Offer) / 8)]);
    var first: usize = 0;
    var count: usize = 0;
    for (inputs, 0..) |row, i| {
        if (!contracts and row.first != 0) {
            rank(offers[first..count]);
            first = count;
        }
        const values = market.quote(row.pair);
        // A prior delivery can change a buyer's grade. Keep rejected
        // contracts in original order so they can be repriced at that time.
        if (!contracts and values[0] == 0) continue;
        offers[count] = .{ .index = @floatFromInt(i), .values = values, .days = row.days, .seller = row.seller };
        count += 1;
    }
    if (!contracts) rank(offers[first..count]);
    data[0] = @floatFromInt(count);
    return true;
}

test "rank within a spot order by assessed price, time, seller and insertion order" {
    var data: [1 + 11 * 9]f64 = @splat(0);
    const rows: []Candidate = @ptrCast(data[1..]);
    for (rows) |*r| r.* = .{
        .pair = .{ .ask = 4, .bid = 16, .freight = 0, .grade = 1, .retained = 1, .duty = 0, .preference = 1, .fixed = -1 },
        .first = 0,
        .days = 10,
        .seller = 2,
    };
    rows[0].first = 1;
    rows[0].pair.preference = 2;
    rows[1].first = 1;
    rows[1].pair.grade = 0;
    rows[2].first = 1;
    rows[2].pair.duty = 10;
    rows[3].days = 20;
    rows[4].seller = 3;
    rows[6].pair.preference = 0.9;
    rows[8].first = 1;
    rows[8].pair.ask = 1;
    try std.testing.expect(quotes(&data));
    try std.testing.expectEqual(@as(f64, 7), data[0]);
    const out: []Offer = @ptrCast(data[1..][0..56]);
    for (out, [_]f64{ 0, 6, 5, 7, 4, 3, 8 }) |q, i| try std.testing.expectEqual(i, q.index);
}
test "contracts retain rejected rows and precedence beyond the old 512 pair limit" {
    var data: [1 + 11 * 513]f64 = @splat(0);
    data[0] = 1;
    const rows: []Candidate = @ptrCast(data[1..]);
    rows[512].pair = .{ .ask = 1, .bid = 10, .grade = 1, .retained = 1, .freight = 0, .preference = 1, .fixed = 5, .duty = 0 };
    try std.testing.expect(quotes(&data));
    try std.testing.expectEqual(@as(f64, 513), data[0]);
    const out: []Offer = @ptrCast(data[1..][0 .. 513 * 8]);
    for (out, 0..) |q, i| try std.testing.expectEqual(@as(f64, @floatFromInt(i)), q.index);
    try std.testing.expectEqual(@as(f64, 5), out[512].values[0]);
    try std.testing.expect(!quotes(data[0 .. data.len - 1]));
}
