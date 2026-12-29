const std = @import("std");

// Heads stay in depot order. Later lots are linked immediately after
// the head, preserving the order used for partial deliveries.
const Lot = extern struct {
    region: f64,
    emergency: f64,
    domestic: f64,
    foreign: f64,
    grade: f64,
    received: f64,
    manual: f64,
    sent: f64,
    stock: f64,
    wanted: f64,
    resale: f64,
    bid: f64,
    supplied: f64,
    ask: f64,
    preference: f64,
    demand: f64,
    supply: f64,
    next_order: f64,
    next_offer: f64,
    inventory: f64,

    fn same(a: Lot, b: Lot) bool {
        return a.emergency == b.emergency and a.domestic == b.domestic and a.foreign == b.foreign and a.grade == b.grade;
    }
};
fn earlier(rows: []const Lot, a: f64, b: f64) bool {
    const x = rows[@intFromFloat(a)].ask;
    const y = rows[@intFromFloat(b)].ask;
    return if (x == y) a < b else x < y;
}

pub fn pool(data: []f64) bool {
    const width = @sizeOf(Lot) / 8;
    if (data.len < 4 or (data.len - 4) % (width + 1) != 0) return false;
    const n = (data.len - 4) / (width + 1);
    const order = data[4..][0..n];
    const rows: []Lot = @ptrCast(data[4 + n ..]);
    const industrial = data[0] >= 5;
    const manual = data[0] == 0 or data[0] == 2 or data[0] == 3 or data[0] == 4 or data[0] == 20 or data[0] == 31 or data[0] == 33;
    var start: usize = 0;
    var sellers: usize = 0;
    data[1] = 1;
    for (rows, 0..) |*b, i| {
        if (rows[start].region != b.region) start = i;
        b.demand = 0;
        b.supply = 0;
        b.next_order = -1;
        b.next_offer = -1;
        b.inventory = 0;
        if (industrial) rows[start].inventory += b.stock;
        if (b.wanted > 0 and (b.received > 0 or (manual and b.emergency != 0 and b.manual > 0))) {
            if (b.supplied >= 0) data[1] = 0;
            b.demand = b.wanted;
            if (industrial and b.resale == 0) for (rows[start..i]) |*p| {
                if (p.demand <= 0 or p.resale != 0 or p.bid != b.bid or !p.same(b.*)) continue;
                p.demand += b.wanted;
                b.demand = 0;
                b.next_order = p.next_order;
                p.next_order = @floatFromInt(i);
                break;
            };
        }
        if (!(b.supplied > 0 and b.sent > 0)) continue;
        b.supply = b.supplied;
        if (industrial) for (rows[start..i]) |*p| {
            if (p.supply <= 0 or p.ask != b.ask or p.preference != b.preference or !p.same(b.*)) continue;
            p.supply += b.supplied;
            b.supply = 0;
            b.next_offer = p.next_offer;
            p.next_offer = @floatFromInt(i);
            break;
        };
        if (b.supply > 0) {
            order[sellers] = @floatFromInt(i);
            sellers += 1;
        }
    }
    std.mem.sortUnstable(f64, order[0..sellers], @as([]const Lot, rows), earlier);
    data[2] = @floatFromInt(sellers);
    return true;
}

test "regional links reverse followers, but not heads or equal asks" {
    const t = std.testing;
    var data: [4 + 4 * 21]f64 = @splat(0);
    data[0] = 7;
    const rows: []Lot = @ptrCast(data[8..]);
    for (rows) |*b| {
        b.wanted = 3;
        b.supplied = 4;
        b.stock = 7;
        b.sent = 1;
        b.received = 1;
    }
    rows[3].region = 1;
    rows[2].resale = 1;
    try t.expect(pool(&data));
    try t.expectEqual(21, rows[0].inventory);
    try t.expectEqual(6, rows[0].demand);
    try t.expectEqual(12, rows[0].supply);
    try t.expectEqual(2, rows[0].next_offer);
    try t.expectEqual(1, rows[2].next_offer);
    try t.expectEqualSlices(f64, &.{ 0, 3 }, data[4..6]);
    data[0] = 1;
    try t.expect(pool(&data));
    try t.expectEqual(4, data[2]);
    try t.expect(!pool(data[1..]));
}
