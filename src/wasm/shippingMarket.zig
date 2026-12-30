const std = @import("std");

fn take(comptime T: type, rest: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(rest.len / width))) or @floor(n) != n) return null;
    const end = @as(usize, @intFromFloat(n)) * width;
    const result: []T = @ptrCast(rest.*[0..end]);
    rest.* = rest.*[end..];
    return result;
}

// Port rotation and the seller catalogue are fixed before surface matching.
// A search can use the last berth, but only two attempts per free berth.
const Port = extern struct {
    serial: f64,
    founded: f64,
    blockade: f64,
    damage: f64,
    unstable: f64,
    reserves: f64,
    oxygen: f64,
    room: f64,
    capacity: f64,
    parked: f64,
    count: f64,
    review: f64,
    requests: f64,
    slots: f64,
};
const Item = extern struct { held: f64, spare: f64, listed: f64 };
pub fn survey(data: []f64) bool {
    if (data.len < 3) return false;
    var rest = data[3..];
    while (rest.len > 0) {
        const p = &(take(Port, &rest, 1) orelse return false)[0];
        const items = take(Item, &rest, p.count) orelse return false;
        const rotate = data[2] == 1 or @rem(data[1] + p.serial, data[2]) == 0;
        const urgent = data[0] - p.founded < 360 or p.blockade != 0 or p.damage >= 0.25 or p.unstable != 0 or p.reserves < 0.22 or p.oxygen < 0.95;
        p.review = if (p.room > 0 and (rotate or urgent)) 1 else 0;
        p.requests = @max(1, @floor(p.capacity / 4));
        p.slots = 2 * p.room;
        for (items) |*item| {
            item.listed = if (p.room <= 0 or item.held <= 0 or item.spare <= 0) 0 else if (p.parked != 0) 2 else 1;
        }
    }
    return true;
}

const Seller = extern struct {
    id: f64,
    port: f64,
    serial: f64,
    body: f64,
    radius: f64,
    ring: f64,
    ask: f64,
    fn cheaper(_: void, a: Seller, b: Seller) bool {
        return a.ask < b.ask or (a.ask == b.ask and a.id < b.id);
    }
};
const Buyer = extern struct {
    port: f64,
    serial: f64,
    body: f64,
    radius: f64,
    ring: f64,
    outlet: f64,
    target: f64,
    remainder: f64,
    wanted: f64,
    pending: f64,
    resale: f64,
    cap: f64,
    need: f64,
    count: f64,
    selected: [16]f64,
};
fn due(period: f64, a: Seller, b: *const Buyer) bool {
    const distance = @abs(a.radius - b.radius);
    if (distance < 0.1) return true;
    const offset = a.serial * 7 + b.serial * 11;
    return @rem(period + offset, @min(8, 2 + @ceil(distance))) == 0;
}
// Eight price leaders plus a rotating window of eight. Preserve ascending
// prices across the wrap. Local offers still occupy their place in the list.
pub fn shortlist(data: []f64) bool {
    if (data.len < 2) return false;
    var rest = data[2..];
    while (rest.len > 0) {
        const header = take(f64, &rest, 2) orelse return false;
        const sellers = take(Seller, &rest, header[0]) orelse return false;
        const buyers = take(Buyer, &rest, header[1]) orelse return false;
        std.mem.sortUnstable(Seller, sellers, {}, Seller.cheaper);
        for (buyers) |*b| {
            b.count = 0;
            b.need = if (b.resale >= 0) b.resale else if (b.target > 0) @min(b.remainder, b.wanted - b.pending) else 0;
            if (!(b.need > 0)) continue;
            var prefix = sellers.len;
            var second: usize = 0;
            if (sellers.len > 16) {
                const tail = sellers.len - 8;
                const phase = data[1] + if (std.math.isFinite(b.serial)) b.serial else 0;
                if (!std.math.isFinite(phase)) return false;
                const start: usize = @intFromFloat(@mod(phase, @as(f64, @floatFromInt(tail))));
                prefix = 8 + ((start + 8) -| tail);
                second = 8 + start;
            }
            var n: usize = 0;
            for (0..@min(16, sellers.len)) |k| {
                const a = sellers[if (k < prefix) k else second + k - prefix];
                if (a.ask >= b.cap) break;
                if (a.port == b.port or a.port == b.outlet or (a.body == b.body and a.ring == 0 and b.ring == 0) or !due(data[0], a, b)) continue;
                b.selected[n] = a.id;
                n += 1;
            }
            b.count = @floatFromInt(n);
        }
    }
    return true;
}

// The observed number of free slots may only decrease during dispatch.
// Keep a conditional dock priority until the actual attempt and a complete
// search budget table indexed by consumed slots, never by successful bids.
const Dock = extern struct { ahead: f64, critical: f64, parked: f64, seller_room: f64, buyer_room: f64, ceiling: f64 };
pub fn dispatch(data: []f64) bool {
    if (data.len < 2) return false;
    var rest = data[2..];
    const tries = take(f64, &rest, data[0]) orelse return false;
    const docks = take(Dock, &rest, data[1]) orelse return false;
    if (rest.len != 0) return false;
    for (tries, 0..) |*t, i| t.* = @floatFromInt(i / 2 + 1);
    for (docks) |*d| {
        d.ceiling = if (d.ahead >= 1 and d.critical == 0 and d.parked > 0 and d.seller_room > 0 and d.buyer_room > 0) d.ahead else -1;
    }
    return true;
}

const Cargo = extern struct {
    full: f64,
    blocked: f64,
    remainder: f64,
    dock: f64,
    gap: f64,
    wanted: f64,
    pending: f64,
    spare: f64,
    local: f64,
    cap: f64,
    ask: f64,
    gross: f64,
    grade: f64,
    freight: f64,
    quantity: f64,
    bid: f64,
};
pub fn convoy(data: []f64) bool {
    if (data.len % 16 != 0) return false;
    const rows: []Cargo = @ptrCast(data);
    for (rows) |*r| {
        r.quantity = 0;
        if (r.remainder < 0 and (r.full == 0 or r.blocked != 0)) continue;
        const inf = std.math.inf(f64);
        const qty = @min(if (r.remainder < 0) inf else r.remainder, if (r.dock == 0) inf else r.gap - r.pending, r.wanted - r.pending);
        if (!(qty > 1e-9 and r.spare > 0 and r.ask < r.cap)) continue;
        var bid = r.local;
        if (r.cap > bid and r.grade >= 1 and std.math.isFinite(r.gross)) {
            const landed = (r.ask + r.freight) * r.gross;
            if (landed > bid) bid = @min(r.cap, landed * 1.1);
        }
        if (!(bid * @min(1, r.grade) > r.ask * r.gross)) continue;
        r.quantity = qty;
        r.bid = if (bid > r.local) bid else 0;
    }
    return true;
}

test "rotation, urgency and available sellers are independent" {
    var data = [_]f64{ 1000, 3, 2, 2, 200, 0, 0, 0, 0.8, 1, 3, 10, 1, 2, 0, 0, 0, 4, 0, 0, 4, 3, 0 };
    try std.testing.expect(survey(&data));
    try std.testing.expectEqual(0, data[14]);
    try std.testing.expectEqual(2, data[15]);
    try std.testing.expectEqual(0, data[19]);
    try std.testing.expectEqual(2, data[22]);
    data[8] = 0.21;
    try std.testing.expect(survey(&data));
    try std.testing.expectEqual(1, data[14]);
    try std.testing.expect(!survey(data[0..22]));
}

test "eight lowest offers and a wrapping rotating shortlist preserve tie order" {
    var data: [4 + 19 * 7 + 30]f64 = @splat(0);
    data[0..4].* = .{ 0, 8, 19, 1 };
    for (0..19) |i| {
        const k = 4 + i * 7;
        data[k] = @floatFromInt(i);
        data[k + 1] = data[k];
        data[k + 6] = 10;
    }
    const b = data[4 + 19 * 7 ..];
    b[0..12].* = .{ 101, 0, 1, 0, 0, -1, 1, 20, 12, 5, -1, 11 };
    try std.testing.expect(shortlist(&data));
    try std.testing.expectEqualSlices(f64, &.{ 7, 16, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 18 }, b[12..]);
    b[5] = 6;
    b[10] = 11;
    try std.testing.expect(shortlist(&data));
    try std.testing.expectEqual(11, b[12]);
    try std.testing.expectEqual(15, b[13]);
    b[2] = 0;
    try std.testing.expect(shortlist(&data));
    try std.testing.expectEqual(0, b[13]);
    b[2] = 1;
    b[3] = 1;
    data[0] = 1;
    try std.testing.expect(shortlist(&data));
    try std.testing.expectEqual(0, b[13]);
    try std.testing.expect(!shortlist(data[0 .. data.len - 1]));
}

test "dock priority respects critical ports and the final two searches" {
    var data = [_]f64{ 5, 2, 0, 0, 0, 0, 0, 3, 0, 1, 2, 4, 0, 3, 1, 1, 2, 4, 0 };
    try std.testing.expect(dispatch(&data));
    try std.testing.expectEqualSlices(f64, &.{ 1, 1, 2, 2, 3 }, data[2..7]);
    try std.testing.expectEqual(3, data[12]);
    try std.testing.expectEqual(-1, data[18]);
    try std.testing.expect(!dispatch(data[0..18]));
}

test "convoy remainders bypass prior bookings but not quality and incoming volume" {
    var row = [_]f64{ 1, 1, -1, 1, 7, 15, 3, 1, 10, 14, 11, 1, 1, 2, 0, 0 };
    try std.testing.expect(convoy(&row));
    try std.testing.expectEqual(0, row[14]);
    row[2] = 6;
    try std.testing.expect(convoy(&row));
    try std.testing.expectEqualSlices(f64, &.{ 4, 14 }, row[14..]);
    row[12] = 0.9;
    try std.testing.expect(convoy(&row));
    try std.testing.expectEqual(0, row[14]);
    try std.testing.expect(!convoy(row[0..15]));
}
