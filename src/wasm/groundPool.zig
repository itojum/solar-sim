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
    if (data.len >= 4 and data[0] < 0) return candidates(data);
    const width = @sizeOf(Lot) / 8;
    if (data.len < 4 or (data.len - 4) % (width + 1) != 0) return false;
    const n = (data.len - 4) / (width + 1);
    const order = data[4..][0..n];
    const rows: []Lot = @ptrCast(data[4 + n ..]);
    const industrial = data[0] >= 5;
    const manual = manualItem(data[0]);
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

const Terms = extern struct {
    budget: f64,
    closed: f64,
    cash: f64,
    sales: f64,
    keep: f64,
    use: f64,
    sites: f64,
    owner: f64,
    outlet: f64,
};
pub fn eligible(item: f64, budget: f64, closed: f64, resale: f64, cash: f64, sales: f64) bool {
    if (budget != 0 or closed != 0) return true;
    if (resale != 0 or cash < 0) return false;
    return item == 3 or sales > 0;
}
fn canBid(item: f64, rows: []const Lot, terms: []const Terms, head: usize) bool {
    var i = head;
    while (true) {
        const r = rows[i];
        const t = terms[i];
        if (r.wanted > 0 and eligible(item, t.budget, t.closed, r.resale, t.cash, t.sales)) return true;
        if (r.next_order < 0) return false;
        i = @intFromFloat(r.next_order);
    }
}

// Appended to the existing pool ledger. Seller indices use the stable
// ask order, including the original site order among ties.
fn candidates(data: []f64) bool {
    const shipping = data[1] != 0;
    const mass = data[2];
    const item = -1 - data[0];
    const count = data[3];
    if (!(count > 0 and count == @floor(count) and count <= @as(f64, @floatFromInt((data.len - 4) / 30)))) return false;
    const n: usize = @intFromFloat(count);
    const end = 4 + 21 * n;
    data[0] = item;
    if (item < 0 or !pool(data[0..end])) return false;
    const rows: []const Lot = @ptrCast(data[4 + n .. end]);
    const terms: []const Terms = @ptrCast(data[end..][0 .. 9 * n]);
    const out = data[end + 9 * n ..];
    const sellers = data[4..][0..@intFromFloat(data[2])];
    var k: usize = 0;
    for (rows, terms, 0..) |buyer, b, i| {
        if (!(buyer.demand > 0)) continue;
        if (!shipping and data[1] != 0 and !canBid(item, rows, terms, i)) continue;
        const manual = buyer.emergency != 0 and manualItem(item);
        for (sellers) |id| {
            const j: usize = @intFromFloat(id);
            const seller = rows[j];
            const s = terms[j];
            if (seller.ask >= buyer.bid) break;
            if (s.sites == 1 and s.keep >= seller.supply and s.use >= buyer.bid) continue;
            if (seller.next_offer < 0 and (i == j or b.outlet == id)) continue;
            const domestic = b.owner == s.owner;
            const days = if (domestic) @max(seller.domestic, if (manual) 60 else buyer.domestic) else @max(seller.foreign, if (manual) 160 else buyer.foreign);
            const ratio = seller.grade / @max(1, buyer.grade);
            if (!std.math.isFinite(days) or !(ratio > 0)) continue;
            const grade = if (ratio <= 1 or item < 15 or item == 33 or item == 39) @min(1, ratio) else @min(1.5, @sqrt(ratio));
            // The five basic goods also pay a distance surcharge computed
            // by the host with the same spherical trig as the TS market.
            const freight = 0.008 * mass + seller.ask * @as(f64, if (domestic) 0.008 else 0.025);
            if (item >= 5 and seller.ask + freight >= buyer.bid) continue;
            if (out.len - k < 5) return false;
            out[k..][0..5].* = .{ @floatFromInt(i), id, days, grade, freight };
            k += 5;
        }
    }
    data[3] = @floatFromInt(k / 5);
    return true;
}
fn manualItem(i: f64) bool {
    return i == 0 or i == 2 or i == 3 or i == 4 or i == 20 or i == 31 or i == 33;
}

test "pooled bidder with a solvent follower skips protected inventory and overpriced freight" {
    const n = 5;
    const offset = 4 + n * 30;
    var data: [offset + 5]f64 = @splat(0);
    data[0..4].* = .{ -16, 0, 1, n };
    const lots: []Lot = @ptrCast(data[4 + n .. 4 + n * 21]);
    const terms: []Terms = @ptrCast(data[4 + n * 21 .. offset]);
    for (lots, terms, 0..) |*lot, *t, k| {
        t.sites = 1;
        t.outlet = -1;
        lot.grade = 1;
        if (k < 2) {
            lot.wanted = 2;
            lot.bid = 10;
            lot.supplied = -1;
            lot.received = 3;
            t.sites = 2;
        } else {
            lot.region = @floatFromInt(k);
            lot.sent = 10;
            lot.supplied = 3;
            lot.ask = if (k == 4) 9.99 else 4;
            t.owner = 1;
        }
    }
    terms[1].sales = 1;
    terms[2].keep = 3;
    terms[2].use = 10;
    lots[3].grade = 1.44;
    lots[3].foreign = 12;
    try std.testing.expect(pool(&data));
    try std.testing.expectEqual(1, data[3]);
    try std.testing.expectEqual([4]f64{ 0, 3, 12, 1.2 }, data[offset .. offset + 4].*);
    data[0..4].* = .{ -16, 0, 1, n };
    terms[1].cash = -1;
    try std.testing.expect(pool(&data));
    try std.testing.expectEqual(0, data[3]);
    data[0..4].* = .{ -16, 1, 1, n };
    try std.testing.expect(pool(&data));
    try std.testing.expectEqual(1, data[3]);
    data[0..4].* = .{ -16, 1, 1, n };
    terms[0].outlet = 3;
    try std.testing.expect(pool(&data));
    try std.testing.expectEqual(0, data[3]);
}
