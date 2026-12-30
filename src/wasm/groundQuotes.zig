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
    if (offers.len == 0) return;
    if (offers.len > 1) std.mem.sortUnstable(Offer, offers, {}, Offer.before);
    // A flight competes on landed price, not the preference-adjusted rank.
    // The host already knows the seller from the candidate index.
    var ceiling = offers[0].values[2];
    for (offers[1..]) |o| ceiling = @min(ceiling, o.values[2]);
    offers[0].seller = ceiling;
}

// One commodity on one surface (or one commodity's contracts). Compact
// accepted offers into the consumed input. An order boundary applies even
// if the first candidate or the entire preceding order was rejected.
pub fn quotes(data: []f64) bool {
    if (data.len > 0 and data[0] == 2) return opening(data);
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

const OpeningRow = extern struct {
    candidate: Candidate,
    owner: f64,
    premium: f64,
    buyer: f64,
};
const Priced = extern struct {
    offer: Offer,
    owner: f64,
    premium: f64,
    buyer: f64,
    first: f64,

    fn before(_: void, a: Priced, b: Priced) bool {
        return Offer.before({}, a.offer, b.offer);
    }

    // As in ground.auction, only the cheapest seller's risk matters.
    // Every opening supply is live, so the promoted offer always wins.
    fn promote(rows: []Priced) void {
        if (rows.len < 2) return;
        std.mem.sortUnstable(Priced, rows, {}, before);
        const best = rows[0];
        const landed = best.offer.values[2];
        if (best.premium == 0 or rows[1].offer.values[3] > landed * 1.08 * 1.01) return;
        for (rows[1..], 1..) |other, i| {
            if (other.owner != best.owner and other.offer.values[2] <= landed * (1 + best.premium) and other.offer.days <= best.offer.days + 30) {
                std.mem.copyBackwards(Priced, rows[1..][0..i], rows[0..i]);
                rows[0] = other;
                return;
            }
        }
    }
};
const Bid = extern struct {
    index: f64,
    buyer: f64,

    fn before(offers: []const Offer, a: Bid, b: Bid) bool {
        const left = offers[@intFromFloat(a.index)];
        const right = offers[@intFromFloat(b.index)];
        if (left.values[4] != right.values[4]) return left.values[4] > right.values[4];
        if (left.days != right.days) return left.days < right.days;
        if (a.buyer != b.buyer) return a.buyer < b.buyer;
        return a.index < b.index;
    }
};

fn opening(data: []f64) bool {
    const width = @sizeOf(OpeningRow) / 8;
    if (data.len <= 1 or (data.len - 1) % width != 0) return false;
    const inputs: []const OpeningRow = @ptrCast(data[1..]);
    const n = inputs.len;
    // Keep 12 words per accepted row, then reuse the remaining 2 per
    // candidate for bids only after the entire input has been consumed.
    const priced: []Priced = @ptrCast(data[1..][0 .. 12 * n]);
    var count: usize = 0;
    var first = true;
    for (inputs, 0..) |row, i| {
        const c = row.candidate;
        if (c.first != 0) first = true;
        const values = market.quote(c.pair);
        if (values[0] == 0) continue;
        priced[count] = .{
            .offer = .{ .index = @floatFromInt(i), .values = values, .days = c.days, .seller = c.seller },
            .owner = row.owner,
            .premium = row.premium,
            .buyer = row.buyer,
            .first = if (first) 1 else 0,
        };
        first = false;
        count += 1;
    }
    const offers: []Offer = @ptrCast(data[1..][0 .. 8 * n]);
    const bids: []Bid = @ptrCast(data[1 + 12 * n ..]);
    var active: usize = 0;
    var start: usize = 0;
    while (start < count) {
        var end = start + 1;
        while (end < count and priced[end].first == 0) end += 1;
        Priced.promote(priced[start..end]);
        bids[active] = .{ .index = @floatFromInt(start), .buyer = priced[start].buyer };
        active += 1;
        // The second offer still partially overlaps its 12-word source.
        for (start..end) |i| std.mem.copyForwards(f64, data[1 + 8 * i ..][0..8], data[1 + 12 * i ..][0..8]);
        start = end;
    }
    if (active > 1) std.mem.sortUnstable(Bid, bids[0..active], @as([]const Offer, offers), Bid.before);
    data[0] = @floatFromInt(count);
    data[1 + 8 * n] = @floatFromInt(active);
    for (bids[0..active], 0..) |bid, i| data[2 + 8 * n + i] = bid.index;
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

fn openingRow() OpeningRow {
    return .{
        .candidate = .{
            .pair = .{ .ask = 4, .bid = 16, .freight = 0, .grade = 1, .retained = 1, .duty = 0, .preference = 1, .fixed = -1 },
            .first = 1,
            .days = 10,
            .seller = 2,
        },
        .owner = 1,
        .premium = 0,
        .buyer = 3,
    };
}
test "opening fits one candidate and rejects partial input" {
    var data: [1 + 14]f64 = @splat(0);
    data[0] = 2;
    const rows: []OpeningRow = @ptrCast(data[1..]);
    rows[0] = openingRow();
    try std.testing.expect(!quotes(data[0..1]));
    try std.testing.expect(!quotes(data[0..14]));
    try std.testing.expect(quotes(&data));
    try std.testing.expectEqual([11]f64{ 1, 0, 10, 10, 10, 10, 10, 10, 2, 1, 0 }, data[0..11].*);
    data[0] = 2;
    rows[0] = openingRow();
    rows[0].candidate.pair.grade = 0;
    try std.testing.expect(quotes(&data));
    try std.testing.expect(data[0] == 0 and data[9] == 0);
}

test "opening promotes the first qualifying rival and ranks surviving orders by net, days, buyer and original index" {
    const n = 11;
    var data: [1 + 14 * n]f64 = @splat(0);
    data[0] = 2;
    const rows: []OpeningRow = @ptrCast(data[1..]);
    for (rows) |*row| row.* = openingRow();
    rows[0].candidate.pair.grade = 0;
    rows[1].candidate.pair.grade = 0;
    for (rows[2..6]) |*row| row.candidate.first = 0;
    rows[2].candidate.pair.fixed = 10.5;
    rows[2].owner = 2;
    rows[2].candidate.days = 40;
    rows[3].candidate.pair.fixed = 10.2;
    rows[3].owner = 3;
    rows[3].candidate.days = 41;
    rows[4].premium = 0.05;
    rows[5].candidate.pair.fixed = 10.1;
    rows[7].buyer = 2;
    rows[8].candidate.days = 9;
    rows[9].premium = 0.1;
    rows[10].candidate.first = 0;
    rows[10].candidate.pair.fixed = 10.91;
    rows[10].owner = 4;
    try std.testing.expect(quotes(&data));
    try std.testing.expectEqual(@as(f64, 9), data[0]);
    const out: []Offer = @ptrCast(data[1..][0 .. 8 * n]);
    for (out[0..9], [_]f64{ 2, 4, 5, 3, 6, 7, 8, 9, 10 }) |q, i| try std.testing.expectEqual(i, q.index);
    try std.testing.expectEqual([6]f64{ 5, 0, 6, 5, 4, 7 }, data[1 + 8 * n ..][0..6].*);
}

test "a flight must beat the lowest landed price even when a preferred supplier ranks first" {
    var data: [1 + 11 * 2]f64 = @splat(0);
    const rows: []Candidate = @ptrCast(data[1..]);
    rows[0] = openingRow().candidate;
    rows[1] = rows[0];
    rows[1].first = 0;
    rows[1].pair.ask = 5;
    rows[1].pair.preference = 0.9;
    try std.testing.expect(quotes(&data));
    try std.testing.expectEqual(@as(f64, 1), data[1]);
    try std.testing.expectEqual(@as(f64, 10.5), data[4]);
    try std.testing.expectEqual(@as(f64, 10), data[8]);
}
