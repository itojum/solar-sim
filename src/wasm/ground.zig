const std = @import("std");
const market = @import("market.zig");

// Rows are in stable depot order for one product at a time. The first
// depot supplies the region's replacement price. Aggregate inquiries before
// multiplying by cargoMonths, just as for a single projected warehouse.
const Entry = extern struct {
    first: f64,
    last: f64,
    item: f64,
    resale: f64,
    price: f64,
    replacement: f64,
    robot: f64,
    wanted: f64,
    bid: f64,
    pending: f64,
    made: f64,
    stock: f64,
    target: f64,
    used: f64,
    spoiled: f64,
    unpaid: f64,
    inquiries: f64,
};
const Pool = struct {
    store: market.Store = std.mem.zeroes(market.Store),
    pending: f64 = 0,
    ordered: f64 = 0,
    shared: bool = false,
};
// A region may straddle the 4096-word scratch buffer. Every clearing starts
// with a first row and every product resets the accumulator independently.
var pool: Pool = .{};
pub fn open(x: []const f64, out: []f64) usize {
    const width = @sizeOf(Entry) / 8;
    if (x.len <= 1 or (x.len - 1) % width != 0 or (x.len - 1) / width * 5 > out.len) return 0;
    var k: usize = 0;
    var j: usize = 1;
    while (j < x.len) : (j += width) {
        const e: *const Entry = @ptrCast(&x[j]);
        if (e.first != 0) {
            pool = .{ .shared = e.item >= 5 and e.last == 0 };
            pool.store.index = e.item;
            pool.store.price = e.price;
            pool.store.replacement = e.replacement;
            pool.store.robot = e.robot;
        }
        const s = &pool.store;
        if (e.resale != 0 or e.price != s.price) pool.shared = false;
        const amount = @max(0, if (e.resale != 0) e.wanted else if (e.target > 0) e.wanted - e.pending else 0);
        pool.ordered += amount;
        pool.pending += e.pending;
        s.held += e.stock;
        s.target += e.target;
        s.made += e.made;
        s.used += e.used;
        s.spoiled += e.spoiled;
        s.unpaid += e.unpaid;
        s.cargo += e.inquiries;
        out[k..][0..5].* = .{ amount, if (amount > 0) e.bid else 0, 0, 1, 0 };
        if (e.last != 0 and pool.shared and pool.ordered > 0) {
            s.cargo *= x[0];
            const quote = market.orders(s.*);
            out[k + 2] = 1;
            out[k + 3] = @min(1, @max(0, quote[0] - pool.pending) / pool.ordered);
            out[k + 4] = quote[2];
        }
        k += 5;
    }
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
}

const shipping_credit = @import("shippingCredit.zig");
const Desk = extern struct {
    eligible: f64,
    total: f64,
    share: f64,
    approved: f64,
    population: f64,
    coverage: f64,
    damage: f64,
    paid: f64,
    city: f64,
    blocked: f64,
    force: f64,

    // The first four site inputs become the four terminal outputs.
    fn terminal(d: *Desk, volume: f64) void {
        const service = @min(1, @max(0, (1 - d.damage) * d.paid));
        const handling = 0.5 + 0.5 * d.coverage;
        const capacity = @min(service, handling) * @max(1, volume, d.population);
        const manual = d.population >= 80 and d.blocked == 0 and
            (if (d.city != 0) service < 0.05 else service == 0 and d.damage < 0.95);
        d.coverage = if (manual) @min(0.05 * d.population, d.force) else 0;
        d.population = capacity;
        d.damage = @ceil(3 / service);
        d.paid = @ceil(8 / service);
    }
};
// Entry rows are ordered by region, product, depot. Apply a common cap
// before accumulating each port's shopping list in catalogue order.
pub fn openMarket(data: []f64) bool {
    if (data.len < 4) return false;
    const stride = @sizeOf(Desk) / 8;
    const m = position(data[1], data.len - 2) orelse return false;
    const masses = data[3..][0..m];
    var rows = data[3 + m ..];
    const n = position(data[0], 1 + rows.len / stride) orelse return false;
    const desks: []Desk = @ptrCast(rows[0 .. n * stride]);
    rows = rows[n * stride ..];
    const edges = position(data[2], 1 + rows.len / 6) orelse return false;
    if (edges != 0) {
        const recipes: []const [6]f64 = @ptrCast(rows[0 .. edges * 6]);
        rows = rows[edges * 6 ..];
        if (m == 0 or n > rows.len / m) return false;
        const value = rows[0 .. n * m];
        @memset(value, 0);
        for (recipes) |r| {
            const port = position(r[0], n) orelse return false;
            const item = position(r[1], m) orelse return false;
            if (!(r[5] > 0)) return false;
            const v = &value[port * m + item];
            v.* = @max(v.*, r[2] + (r[3] - r[4]) / r[5]);
        }
        rows = rows[n * m ..];
    }
    for (desks) |*d| {
        d.approved = 0;
        if (d.eligible <= 0) continue;
        const book = shipping_credit.Book.parse(&rows) orelse return false;
        d.approved = book.p.approved;
    }
    if (rows.len == 0) return false;
    const width = @sizeOf(Entry) / 8;
    if ((rows.len - 1) % (width + 6) != 0) return false;
    const count = (rows.len - 1) / (width + 6);
    const input = rows[0 .. 1 + count * width];
    const ids = rows[input.len..][0..count];
    const out = rows[input.len + count ..];
    if (count == 0) {
        for (desks) |*d| d.terminal(0);
        return true;
    }
    if (input[1] == 0 or open(input, out) != out.len) return false;
    const entries: []const Entry = @ptrCast(input[1..]);
    // Reuse the share column for target mass until credit allocation.
    for (desks) |*d| {
        d.total = 0;
        d.share = 0;
    }
    var first: usize = 0;
    for (entries, 0..) |e, i| {
        if (e.last == 0) continue;
        const end = 5 * i;
        const bid = out[end + 4];
        for (first..i + 1) |j| {
            const d = &desks[position(ids[j], n) orelse return false];
            const item = position(entries[j].item, m) orelse return false;
            d.share += masses[item] * entries[j].target;
            const k = j * 5;
            out[k + 4] = if (out[k] > 0) 0 else -1;
            if (out[k] <= 0 or d.eligible < 0) continue;
            if (out[end + 2] != 0) {
                out[k] *= out[end + 3];
                out[k + 1] = @min(out[k + 1], bid);
            }
            d.total += out[k] * out[k + 1];
        }
        first = i + 1;
    }
    if (first != count) return false;
    for (desks) |*d| {
        d.terminal(d.share);
        const cash = d.approved;
        d.share = if (d.total > cash) cash / d.total else -1;
    }
    for (ids, 0..) |v, i| {
        const d = desks[@intFromFloat(v)];
        const k = i * 5;
        if (out[k + 4] == 0) out[k + 4] = if (d.share >= 0) d.share * out[k] * out[k + 1] else -1;
    }
    return true;
}

// All auctions have finished, but each group keeps the stock snapshot from
// its own auction. Reuse the consumed input columns for the result.
pub fn gaps(data: []f64) bool {
    var rest = data;
    while (rest.len != 0) {
        if (rest.len < 2) return false;
        const need = rest[0];
        const n = position(rest[1], 1 + (rest.len - 2) / 6) orelse return false;
        if (n == 0) return false;
        const rows: [][6]f64 = @ptrCast(rest[2..][0 .. n * 6]);
        rest = rest[2 + n * 6 ..];
        var missing = need;
        if (need > 0) for (rows) |r| {
            missing -= r[2] + r[3];
        };
        const pooled = need > 0 and missing > 0;
        var uncovered: f64 = 0;
        var spare: f64 = 0;
        for (rows) |*r| {
            const use = @min(r[0], r[1]);
            const gap = if (pooled) missing * (@max(0, use) / need) else if (need == 0 and r[0] > 0) @max(0, use - r[2] - r[3]) else 0;
            r[0] = gap;
            if (!pooled and gap == 0) continue;
            const difference = gap - r[5];
            if (pooled) {
                if (difference > 0) uncovered += difference else spare -= difference;
            }
            r[4] += @max(0, difference);
            r[5] = @max(r[5], gap);
        }
        if (uncovered > 0 and spare > 0) {
            const transfer = @min(1, uncovered / spare);
            for (rows) |*r| {
                const moved = (r[5] - r[0]) * transfer;
                r[4] -= moved;
                r[5] -= moved;
            }
        }
        for (rows) |r| if (!std.math.isFinite(r[0]) or !std.math.isFinite(r[4]) or !std.math.isFinite(r[5])) return false;
    }
    return true;
}

test "pool across blocks while keeping resale orders independent" {
    var out: [5]f64 = undefined;
    const first = [_]f64{ 3, 1, 0, 15, 0, 10, -1, 0, 22, 10, 2, 0, 0, 100, 22, 0, 0, 0 };
    var last = [_]f64{ 3, 0, 1, 15, 0, 10, -1, 0, 0, 10, 0, 0, 200, 100, 0, 0, 0, 0 };
    try std.testing.expectEqual(@as(usize, 5), open(&first, &out));
    try std.testing.expectEqual(@as(f64, 20), out[0]);
    try std.testing.expectEqual(@as(usize, 5), open(&last, &out));
    try std.testing.expectEqual([5]f64{ 0, 0, 1, 0, 10 }, out);
    last[4] = 1;
    last[8] = 4;
    _ = open(&first, &out);
    _ = open(&last, &out);
    try std.testing.expectEqual([5]f64{ 4, 10, 0, 1, 0 }, out);
}
test "depot credit shared by two orders in a single opening" {
    const start = 3 + 16 + 11 + 52 + 1;
    var data: [start + 2 * 23]f64 = @splat(0);
    data[0] = 1;
    data[1] = 16;
    data[19] = 1;
    data[30 + 20] = 10;
    data[start - 1] = 3;
    for (0..2) |j| data[start + 17 * j ..][0..17].* = .{ 1, 1, 15, 0, 10, -1, 0, 2, 5, 0, 0, 0, 100, 22, 0, 0, 0 };
    try std.testing.expect(openMarket(&data));
    try std.testing.expectEqual(@as(f64, 5), data[data.len - 6]);
    try std.testing.expectEqual(@as(f64, 5), data[data.len - 1]);
    data[start + 34] = 1;
    try std.testing.expect(!openMarket(&data));
}
test "opening values shared inputs and sizes transport before the first sale" {
    var data: [4 + 11 + 12 + 1 + 1 + 23]f64 = @splat(0);
    data[0..4].* = .{ 1, 1, 2, 3 };
    data[8..15].* = .{ 100, 0.5, 0, 1, 1, 0, 2 };
    data[15..27].* = .{ 0, 0, 5, 20, 6, 2, 0, 0, 5, 17, 8, 1 };
    data[28] = 3;
    data[29..46].* = .{ 1, 1, 0, 0, 10, -1, 0, 2, 5, 0, 0, 0, 100, 22, 0, 0, 0 };
    try std.testing.expect(openMarket(&data));
    try std.testing.expectEqual([4]f64{ 225, 0, 3, 8 }, data[8..12].*);
    try std.testing.expectEqual(@as(f64, 14), data[27]);
    data[8..15].* = .{ 100, 1, 1, 1, 1, 0, 2 };
    try std.testing.expect(openMarket(data[0..29]));
    const inf = std.math.inf(f64);
    try std.testing.expectEqual([4]f64{ 0, 2, inf, inf }, data[8..12].*);
    data[16] = 1;
    try std.testing.expect(!openMarket(&data));
}
test "transfer a warehouse order before adding uncovered industrial losses" {
    var rows = [_]f64{ 10, 2, 10, 100, 0, 1, 0, 0, 0, 100, 3, 0, 4, 4 };
    try std.testing.expect(gaps(&rows));
    try std.testing.expectEqual(@as(f64, 6), rows[2]);
    try std.testing.expectEqual([2]f64{ 6, 6 }, rows[6..8].*);
    try std.testing.expectEqual([2]f64{ 0, 0 }, rows[12..14].*);
}
test "one unbroken regional order beyond the former block limit" {
    var data: [2 + 700 * 6]f64 = @splat(0);
    data[0] = 10;
    data[1] = 700;
    data[2..8].* = .{ 10, 100, 0, 1, 0, 0 };
    data[data.len - 6 ..].* = .{ 0, 100, 3, 0, 4, 4 };
    try std.testing.expect(gaps(&data));
    try std.testing.expectEqual([2]f64{ 6, 6 }, data[6..8].*);
    try std.testing.expectEqual([2]f64{ 0, 0 }, data[data.len - 2 ..].*);
    try std.testing.expect(!gaps(data[0 .. data.len - 1]));
}

// Numeric ID ranks use UTF-16 lexical order. The original index is the
// final key for every book, including equal contract and fallback prices.
fn earlier(keys: []const f64, a: f64, b: f64) bool {
    const i: usize = @intFromFloat(a);
    const j: usize = @intFromFloat(b);
    for (keys[4 * i ..][0..4], keys[4 * j ..][0..4]) |l, r| {
        if (l != r) return l < r;
    }
    return i < j;
}
pub fn rank(x: []const f64, out: []f64) usize {
    if (x.len % 4 != 0 or out.len < x.len / 4) return 0;
    const order = out[0 .. x.len / 4];
    for (order, 0..) |*v, i| v.* = @floatFromInt(i);
    std.mem.sortUnstable(f64, order, x, earlier);
    return order.len;
}

const Ladder = struct {
    first: f64 = 0,
    days: f64 = 0,
    premium: f64 = 0,
    promoted: f64 = -1,
    selected: f64 = -1,
};
// A ladder starts at the first remaining quote for an order. Keep the
// original row index for pricing, and its promoted position for the cursor.
pub fn auction(input: []f64) bool {
    if (input.len == 0) return false;
    // Negative row count: a flight may have exhausted one or more
    // linked destinations after they received their ground ceiling.
    var data = input;
    if (input[0] < 0) {
        const count = position(-input[0], input.len / 16 + 1) orelse return false;
        const end = 1 + count * 16;
        if (end >= input.len) return false;
        data = input[0..end];
        const item = input[end];
        var checks = input[end + 1 ..];
        var live = false;
        for (0..count) |i| {
            const row = data[1 + i * 11 ..][0..11];
            if (row[0] != 0) {
                if (checks.len < 7) return false;
                const n = position(checks[0], 1 + (checks.len - 1) / 6) orelse return false;
                checks = checks[1..];
                live = false;
                for (0..n) |_| {
                    if (checks[0] > 0 and @import("groundPool.zig").eligible(item, checks[1], checks[2], checks[3], checks[4], checks[5])) live = true;
                    checks = checks[6..];
                }
            }
            if (!live) row[2] = 0;
        }
        if (checks.len != 0) return false;
    }
    if (data.len <= 1 or (data.len - 1) % 16 != 0) return false;
    const n = (data.len - 1) / 16;
    const rows = data[1..][0 .. 11 * n];
    const keys = data[1 + 11 * n ..][0 .. 4 * n];
    const order = data[1 + 15 * n ..];
    if (rows[0] == 0) return false;
    var ladder: Ladder = .{};
    var chosen: usize = 0;
    var count: usize = 0;
    for (0..n) |i| {
        const r = rows[11 * i ..][0..11];
        const pos = r[1];
        if (r[0] != 0) ladder = .{ .first = r[5], .days = r[6], .premium = if (pos == 0) r[4] else 0 };
        if (pos == 1 and r[8] > ladder.first * 1.08 * 1.01) ladder.premium = 0;
        const available = r[2] > 0 and r[3] > 0;
        if (pos > 0 and ladder.premium != 0 and ladder.promoted < 0 and r[5] <= ladder.first * (1 + ladder.premium) and r[7] != 0 and r[6] <= ladder.days + 30) {
            ladder.promoted = pos;
            if (available) {
                ladder.selected = 0;
                chosen = i;
            } else if (ladder.selected >= 0) ladder.selected += 1;
        }
        if (available and ladder.selected < 0) {
            ladder.selected = pos;
            chosen = i;
        }
        if (i + 1 < n and rows[11 * (i + 1)] == 0) continue;
        r[0] = ladder.promoted;
        r[1] = ladder.selected;
        if (ladder.selected < 0) continue;
        const offer = rows[11 * chosen ..][0..11];
        keys[count * 4 ..][0..4].* = .{ -offer[9], offer[6], offer[10], 0 };
        count += 1;
    }
    data[0] = @floatFromInt(count);
    return rank(keys[0 .. 4 * count], order) == count;
}

const Sale = extern struct {
    supply: f64,
    order: f64,
    budget: f64,
    merchants: f64,
    eligible: f64,
    closed: f64,
    contract: f64,
    contract_limit: f64,
    use: f64,
    net: f64,
    pooled: f64,
    same_region: f64,
    inventory: f64,
    need: f64,
    keep: f64,
    policy: f64,
    capacity: f64,
    sent: f64,
    mass: f64,
    room: f64,
    export_limit: f64,
    bid: f64,
    local_price: f64,
    landed: f64,
    used: f64,
    relief: f64,
    balance: f64,
    maintenance: f64,
    held: f64,
    pantry: f64,
    pending: f64,
    relief_cash: f64,
    unit: f64,
    days: f64,
    day: f64,
    freight: f64,
    cost: f64,
    embedded: f64,
    goods: f64,
    approved: f64,
    external: f64,
};
// Only the physical, payable portion of a lot can claim external credit.
// A proposed dispatch is committed only after financing succeeds.
const invoice_width = 16;
// Credit above the full physical invoice cannot alter either the payment
// or the remainder. A negative threshold requires the exact live terms.
fn priceSale(s: Sale, threshold: *f64) [invoice_width]f64 {
    threshold.* = 0;
    var result: [invoice_width]f64 = @splat(0);
    const terms = s.contract != 0;
    if (s.closed == 0) {
        if (s.eligible == 0) return result;
        if (!terms and s.budget == 0 and s.merchants >= @min(s.supply, s.order) * s.unit) return result;
    }
    var free = s.supply;
    if (!terms) {
        if (s.use >= s.net) {
            if (s.pooled != 0) {
                if (s.same_region == 0) free = @min(free, s.inventory - s.need);
            } else free -= s.keep;
        }
        free = @min(free, s.policy);
    }
    if (!(free > 0 and s.capacity > 0)) return result;
    const limit = if (s.mass > 0) @min(s.sent, s.capacity) / s.mass else std.math.inf(f64);
    const physical = @min(free, s.order, limit, s.room);
    const volume = @min(physical, s.contract_limit, s.export_limit);
    if (s.closed != 0) {
        const margin = @min(s.bid, s.local_price) - s.landed;
        if (margin > 0) {
            result[1] = @max(0, @min(physical, s.used)) * margin;
            if (s.relief != 0) {
                const gap = @max(0, -30 * s.balance, s.maintenance) - s.held - s.pantry - s.pending;
                result[2] = @max(0, @min(volume, gap, s.relief_cash / s.unit)) * margin;
            }
        }
        return result;
    }
    if (!(volume > 0)) return result;
    const full = volume * s.unit;
    if (s.merchants <= full) threshold.* = if (s.approved > full) full else -1;
    const cash = if (s.merchants > full) s.merchants else s.approved;
    const ordinary = @max(0, @min(cash, if (terms) std.math.inf(f64) else s.budget));
    const extra = @max(0, @min(s.external, full - cash));
    const amount = @min(volume, (ordinary + extra) / s.unit);
    if (!(amount > 0)) return result;
    const invoice = amount * s.unit;
    const shipping = amount * s.freight;
    const mass = amount * s.mass;
    return .{ 1, amount, ordinary, invoice, s.day + @max(0, s.days - 30), s.supply - amount, s.order - amount, if (std.math.isInf(s.budget)) -1 else s.budget - @min(ordinary, invoice), s.sent - mass, s.capacity - mass, shipping, s.cost * amount + shipping, s.embedded * amount, s.goods * amount, s.inventory - amount, if (full > cash) 1 else 0 };
}
test "rank by group, price, arrival, lexical endpoint and initial position" {
    var out: [5]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 5), rank(&.{ 1, 1, 1, 1, 0, 9, 8, 1, 0, 9, 7, 1, 0, 9, 7, 1, 0, 9, 7, 0 }, &out));
    try std.testing.expectEqual([5]f64{ 4, 2, 3, 1, 0 }, out);
}
test "promote a timely alternative and rank its return before updating the fallback cursor" {
    var data: [1 + 16 * 4]f64 = @splat(0);
    data[1..45].* = .{
        1, 0, 2, 4, 0.08, 100, 5,  0, 100, 120, 0,
        0, 1, 2, 4, 0,    101, 36, 1, 101, 110, 0,
        0, 2, 2, 1, 0,    103, 35, 1, 103, 90,  0,
        1, 2, 1, 2, 0,    103, 35, 1, 103, 100, 1,
    };
    try std.testing.expect(auction(&data));
    try std.testing.expectEqual([2]f64{ 2, 0 }, data[23..25].*);
    try std.testing.expectEqual([2]f64{ -1, 2 }, data[34..36].*);
    try std.testing.expectEqual([2]f64{ 1, 0 }, data[61..63].*);
    data[1] = 0;
    try std.testing.expect(!auction(&data));
}
test "settlement asks for credit only after reserve and handling limits, then prices the shipment" {
    var x = std.mem.zeroes(Sale);
    x.supply = 10;
    x.order = 9;
    x.budget = 8;
    x.merchants = 4;
    x.eligible = 1;
    x.contract_limit = 10;
    x.use = 2;
    x.net = 1;
    x.pooled = 1;
    x.inventory = 9;
    x.need = 4;
    x.policy = 9;
    x.capacity = 12;
    x.sent = 16;
    x.mass = 2;
    x.room = 15;
    x.export_limit = 10;
    x.unit = 2;
    x.days = 41;
    x.day = 80;
    x.freight = 0.25;
    x.cost = 1;
    x.embedded = 0.5;
    x.goods = 1.5;
    x.approved = 0;
    var threshold: f64 = undefined;
    try std.testing.expectEqual([2]f64{ 0, 0 }, priceSale(x, &threshold)[0..2].*);
    x.approved = 10;
    try std.testing.expectEqual([invoice_width]f64{ 1, 4, 8, 8, 91, 6, 5, 0, 8, 4, 1, 5, 2, 6, 5, 0 }, priceSale(x, &threshold));
    try std.testing.expectEqual(@as(f64, -1), threshold);
    x.approved = 11;
    _ = priceSale(x, &threshold);
    try std.testing.expectEqual(@as(f64, 10), threshold);
    x.closed = 1;
    x.used = 2;
    x.bid = 9;
    x.local_price = 8;
    x.landed = 2;
    x.relief = 1;
    x.maintenance = 3;
    x.relief_cash = 10;
    try std.testing.expectEqual([3]f64{ 0, 12, 18 }, priceSale(x, &threshold)[0..3].*);
}
pub fn rankLedger(data: []f64) bool {
    if (data.len % 5 != 0) return false;
    const n = data.len / 5;
    return rank(data[n..], data[0..n]) == n;
}
// Walk the physical lots in dispatch order. A later lot may share either
// endpoint or just the protected stock of one of the two regions. The host
// verifies the predicted state before posting each invoice, as financing
// and inventory release can also change outside this ledger.
const Lot = extern struct {
    s: Sale,
    seller: f64,
    buyer: f64,
    region: f64,
    destination: f64,
    price: f64,
    duty: f64,
    protect: f64,
    held: f64,
    reserve: f64,
    threshold: f64,
};
fn position(v: f64, end: usize) ?usize {
    return if (v >= 0 and v < @as(f64, @floatFromInt(end)) and v == @floor(v)) @intFromFloat(v) else null;
}
// External credit funds the ordinary tranche first. Keep the two floating
// point operations distinct, including when cash already covers that tranche.
fn fundedCash(s: Sale, invoice: [invoice_width]f64) f64 {
    if (s.external > 0 and invoice[15] != 0 and invoice[3] > invoice[2])
        return @max(s.merchants, invoice[2]) + (invoice[3] - invoice[2]);
    return @max(s.merchants, invoice[3]);
}
fn clearSales(data: []f64) bool {
    return clearFunded(data, &.{});
}

// Each sparse credit record links to the previous quote at the same bank.
// Propagate the four shared balances in dispatch order. The host accepts
// a proposal only if its opening balances match the actual posted state.
fn clearFunded(data: []f64, credit: []f64) bool {
    var tail = credit;
    if (data.len == 0) return false;
    const n = position(data[0], data.len) orelse return false;
    const rows = data[1 + n ..];
    const stride = @sizeOf(Lot) / 8 + invoice_width;
    if (rows.len % stride != 0) return false;
    const stocks = data[1..][0..n];
    const split = rows.len / stride * invoice_width;
    const invoices: [][invoice_width]f64 = @ptrCast(rows[0..split]);
    const lots: []Lot = @ptrCast(rows[split..]);
    for (lots, 0..) |*lot, j| {
        const s = &lot.s;
        const from = position(lot.region, n) orelse return false;
        const to = position(lot.destination, n) orelse return false;
        if (lot.seller != -1) {
            const k = position(lot.seller, j) orelse return false;
            const prev = invoices[k];
            s.supply = prev[5];
            s.sent = prev[8];
            if (s.policy > 0 and std.math.isFinite(s.policy)) s.policy = @max(0, s.policy - lots[k].seller);
        }
        if (lot.buyer != -1) {
            const k = position(lot.buyer, j) orelse return false;
            const prev = invoices[k];
            const a = lots[k];
            s.order = prev[6];
            if (!std.math.isInf(s.budget)) s.budget = prev[7];
            s.capacity = prev[9];
            s.merchants = a.buyer;
            lot.held = a.held;
            if (std.math.isFinite(lot.reserve)) s.room = lot.reserve - lot.held;
            if (s.merchants > @min(s.supply, s.order) * s.unit) {
                s.approved = 0;
                s.external = 0;
            }
        }
        if (lot.protect != 0) s.inventory = stocks[from];
        const start = tail;
        var proposal: ?shipping_credit.Book = null;
        if (tail.len > 0 and tail[0] == @as(f64, @floatFromInt(j))) {
            if (tail.len < 6) return false;
            tail = tail[6..];
            if (start[1] != -1) {
                const at = position(start[1], credit.len - start.len) orelse return false;
                if (credit.len - start.len - at < 6 or tail.len < 20) return false;
                const prev = credit[at + 2 ..][0..4];
                tail[0] = prev[0];
                tail[4] = prev[1];
                tail[15] = prev[2];
                tail[17] = prev[3];
            }
            const b = if (start[2] < 0) linked: {
                const used = credit.len - start.len;
                const prior = position(-start[2] - 1, used) orelse return false;
                if (used - prior < 6) return false;
                break :linked shipping_credit.Book.linked(&tail, credit[prior + 6 .. used], s.merchants) orelse return false;
            } else shipping_credit.Book.parse(&tail) orelse return false;
            proposal = b;
            s.approved = b.p.approved;
            if (s.approved >= @min(s.order, s.supply) * s.unit) s.external = 0;
        }
        var result = priceSale(s.*, &lot.threshold);
        if (proposal) |b| {
            const p = b.p;
            start[2..6].* = .{ p.terms.cash, p.terms.loans, p.funding, p.pool };
            if (result[0] == 1 and result[3] > s.merchants and result[3] <= s.approved and s.merchants == p.cash) {
                p.amount = result[3];
                p.arrival = result[4];
                p.commit(b.draws);
                if (p.ok != 0 and p.loan > 0) start[2..6].* = .{ p.reservation[0], p.reservation[1], p.reservation[2], p.pool };
            }
        }
        for (result) |v| if (!std.math.isFinite(v)) return false;
        lot.seller = if (lot.seller == -1) 0 else lots[@intFromFloat(lot.seller)].seller;
        lot.buyer = s.merchants;
        if (result[0] == 1) {
            const amount = result[1];
            const immediate = s.days <= 30;
            // The reserve limit has been consumed. Preserve the exact
            // opening stock for posting, avoiding a subtract/add round trip.
            lot.reserve = lot.held;
            if (immediate) lot.held += amount;
            const value = amount * lot.price;
            const debit = if (immediate) value + value * lot.duty else result[3];
            lot.buyer = fundedCash(s.*, result) - debit;
            if (s.contract == 0) {
                stocks[from] -= amount;
                if (immediate) stocks[to] += amount;
            }
            lot.seller += amount;
        } else {
            result[5] = s.supply;
            result[6] = s.order;
            result[7] = if (std.math.isInf(s.budget)) -1 else s.budget;
            result[8] = s.sent;
            result[9] = s.capacity;
        }
        invoices[j] = result;
    }
    return tail.len == 0;
}

test "settle shared seller, buyer and pooled inventory sequentially, including a rejected lot" {
    var data: [3 + 67 * 4]f64 = @splat(0);
    data[0..3].* = .{ 2, 13, 0 };
    const lots: []Lot = @ptrCast(data[3 + 16 * 4 ..]);
    for (lots) |*lot| {
        lot.s.supply = 8;
        lot.s.order = 7;
        lot.s.budget = 100;
        lot.s.merchants = 80;
        lot.s.eligible = 1;
        lot.s.contract_limit = 100;
        lot.s.pooled = 1;
        lot.s.need = 4;
        lot.s.policy = 100;
        lot.s.capacity = 10;
        lot.s.sent = 12;
        lot.s.mass = 1;
        lot.s.room = 100;
        lot.reserve = 100;
        lot.s.export_limit = 100;
        lot.s.unit = 2;
        lot.s.days = 10;
        lot.s.day = 90;
        lot.price = 1.6;
        lot.duty = 0.25;
        lot.protect = 1;
        lot.destination = 1;
        lot.seller = -1;
        lot.buyer = -1;
    }
    lots[1].seller = 0;
    lots[1].s.export_limit = 0;
    lots[2].seller = 1;
    lots[3].buyer = 2;
    try std.testing.expect(clearSales(&data));
    const result: [][16]f64 = @ptrCast(data[3..][0 .. 16 * 4]);
    try std.testing.expectEqual(@as(f64, 7), result[0][1]);
    try std.testing.expectEqual(@as(f64, 0), result[1][0]);
    try std.testing.expectEqual(@as(f64, 1), result[2][1]);
    try std.testing.expectEqual(@as(f64, 1), result[3][1]);
    try std.testing.expectEqual(@as(f64, 78), lots[3].s.merchants);
    try std.testing.expectEqual(@as(f64, 98), lots[3].s.budget);
    try std.testing.expectEqual([2]f64{ 4, 9 }, data[1..3].*);
    lots[0].seller = 0;
    try std.testing.expect(!clearSales(&data));
}

// Each shipment follows its seller's previous balance, including the owner
// accounts at that warehouse. Dates over 30 days produce an escrow and an
// afloat manifest; only delivered goods earn export income or customs duty.
const Transfer = extern struct {
    previous: f64,
    local: f64,
    open: f64,
    payroll: f64,
    arrears: f64,
    stock: f64,
    cash: f64,
    reserves: f64,
    quantity: f64,
    shipped: f64,
    direct: f64,
    loaded: f64,
    owners: f64,
    buyer_before: f64,
    stock_before: f64,
    cash_before: f64,
    reserves_before: f64,
    sequence: f64,
    next: f64,
    inventory: f64,
    balance: f64,
    debit: f64,
    value: f64,
    duty: f64,
    margin: f64,
    profit: f64,
    landed: f64,
    private: f64,
    freight: f64,
    draw: f64,
};
const Holding = extern struct {
    stock: f64,
    value: f64,
    afloat: f64,
    transit: f64,
    arrived: f64,
    accepted: f64,
    cost: f64,
    delivered: f64,
    refused: f64,
    units: f64,
    charge: f64,
};
const transfer_width = @sizeOf(Transfer) / 8;
const owner_width = @sizeOf(Holding) / 8;
fn ship(t: *Transfer, owners: []Holding, lot: Lot, invoice: [invoice_width]f64) void {
    t.stock_before = t.stock;
    t.cash_before = t.cash;
    t.reserves_before = t.reserves;
    t.next = t.sequence;
    if (invoice[0] != 1) return;
    const amount = invoice[1];
    const immediate = lot.s.days <= 30;
    t.next += 1;
    t.stock -= amount;
    t.buyer_before = lot.reserve;
    t.inventory = lot.held;
    t.balance = lot.buyer;
    t.debit = invoice[3];
    t.draw = 0;
    t.private = 0;
    var all = @max(0, t.quantity - t.direct - t.loaded);
    for (owners) |a| all += a.stock;
    const free = @max(0, all - @max(0, t.shipped - t.direct));
    const part = if (all > 0) @min(free, amount) / all else 0;
    var rest = amount;
    for (owners) |*a| {
        a.units = a.stock * part;
        a.charge = a.value * part;
        if (!(a.units > 0)) continue;
        a.stock -= a.units;
        a.value -= a.charge;
        a.afloat += a.units;
        a.transit += a.charge;
        rest -= a.units;
        if (immediate) {
            t.private += a.units;
            a.afloat = @max(0, a.afloat - a.units);
            a.transit = @max(0, a.transit - a.charge);
            a.arrived += a.units;
            a.accepted += a.units;
            a.delivered += a.units;
            a.cost += a.charge;
        }
    }
    if (!immediate) {
        t.loaded += @max(0, rest);
        return;
    }
    const residual = @max(0, amount - t.private);
    t.shipped += residual;
    if (t.private > 0) t.direct += residual;
    t.value = amount * lot.price;
    t.freight = @min(t.value, @max(0, invoice[10]));
    t.duty = if (t.value != 0) t.value * lot.duty else 0;
    t.profit = t.value - invoice[11];
    t.landed = amount * lot.s.local_price;
    t.debit = t.value + t.duty;
    t.balance = fundedCash(lot.s, invoice) - t.debit;
    t.margin = if (lot.price < t.local) amount * (lot.price - t.local) else t.value - amount * t.local;
    const gap = -t.margin - t.cash;
    if (t.margin < 0 and gap > 0 and t.open != 0) {
        t.draw = @min(gap, @max(0, t.reserves - t.payroll - t.arrears));
        t.reserves -= t.draw;
        t.cash = t.draw - gap;
    } else t.cash += t.margin;
}
// The first slice is the price/quantity ledger. The remaining records
// store the committed numeric effects and sparse owner manifests in order.
pub fn postSales(data: []f64) bool {
    return postFunded(data, &.{});
}
fn postFunded(data: []f64, credit: []f64) bool {
    if (data.len == 0) return false;
    const size = position(data[0], data.len) orelse return false;
    const prices = data[1..][0..size];
    if (!clearFunded(prices, credit)) return false;
    const rows = prices[1 + @as(usize, @intFromFloat(prices[0])) ..];
    const split = rows.len / (@sizeOf(Lot) / 8 + invoice_width) * invoice_width;
    const invoices: [][invoice_width]f64 = @ptrCast(rows[0..split]);
    const lots: []Lot = @ptrCast(rows[split..]);
    const posts = data[1 + size ..];
    var pos: usize = 0;
    for (lots, invoices) |lot, invoice| {
        if (posts.len - pos < transfer_width) return false;
        const t: *Transfer = @ptrCast(&posts[pos]);
        const start = pos + transfer_width;
        const count = position(t.owners, 1 + (posts.len - start) / owner_width) orelse return false;
        const owners: []Holding = @ptrCast(posts[start..][0 .. count * owner_width]);
        if (t.previous != -1) {
            const j = position(t.previous, pos) orelse return false;
            if (pos - j < transfer_width + count * owner_width) return false;
            const old: *const Transfer = @ptrCast(&posts[j]);
            if (old.owners != t.owners) return false;
            t.sequence = old.next;
            t.stock = old.stock;
            t.cash = old.cash;
            t.reserves = old.reserves;
            t.shipped = old.shipped;
            t.direct = old.direct;
            t.loaded = old.loaded;
            const prior: []const Holding = @ptrCast(posts[j + transfer_width ..][0 .. count * owner_width]);
            @memcpy(owners, prior);
        }
        ship(t, owners, lot, invoice);
        pos = start + count * owner_width;
    }
    return pos == posts.len;
}

test "post an immediate sale and delayed escrow against one producer's remaining units" {
    const size = 2 + (invoice_width + @sizeOf(Lot) / 8) * 2;
    const step = transfer_width + owner_width;
    var data: [1 + size + step * 2]f64 = @splat(0);
    data[0] = size;
    data[1] = 1;
    const lots: []Lot = @ptrCast(data[3 + 2 * invoice_width ..][0 .. 2 * @sizeOf(Lot) / 8]);
    for (lots, 0..) |*lot, k| {
        lot.s.supply = 10;
        lot.s.order = 4;
        lot.s.budget = 100;
        lot.s.merchants = 100;
        lot.s.eligible = 1;
        lot.s.contract = 1;
        lot.s.contract_limit = 10;
        lot.s.capacity = 10;
        lot.s.sent = 10;
        lot.s.mass = 1;
        lot.s.room = 100;
        lot.s.export_limit = 10;
        lot.s.unit = 5;
        lot.s.days = if (k == 0) 30 else 60;
        lot.price = 4;
        lot.duty = 0.25;
        lot.seller = if (k == 0) -1 else 0;
        lot.buyer = -1;
        lot.held = 21;
        const t: *Transfer = @ptrCast(&data[1 + size + k * step]);
        t.previous = lot.seller;
        t.local = 6;
        t.open = 1;
        t.stock = 10;
        t.cash = 3;
        t.reserves = 30;
        t.quantity = 5;
        t.owners = 1;
        const a: *Holding = @ptrCast(&data[1 + size + k * step + transfer_width]);
        a.stock = 5;
        a.value = 20;
    }
    try std.testing.expect(postSales(&data));
    const t: *Transfer = @ptrCast(&data[1 + size]);
    try std.testing.expectEqual(@as(f64, 25), t.inventory);
    try std.testing.expectEqual(@as(f64, 80), t.balance);
    try std.testing.expectEqual(@as(f64, 5), t.draw);
    try std.testing.expectEqual(@as(f64, 2), t.direct);
    const later: *Transfer = @ptrCast(&data[1 + size + step]);
    try std.testing.expectEqual(@as(f64, 21), later.inventory);
    try std.testing.expectEqual(@as(f64, 80), later.balance);
    try std.testing.expectEqual(@as(f64, 25), later.reserves);
    try std.testing.expectEqual(@as(f64, 2), later.loaded);
    const owner: *Holding = @ptrCast(&data[1 + size + step + transfer_width]);
    try std.testing.expectEqual(@as(f64, 1), owner.stock);
    try std.testing.expectEqual(@as(f64, 2), owner.afloat);
    try std.testing.expectEqual(@as(f64, 2), owner.arrived);
    try std.testing.expectEqual(@as(f64, 8), owner.transit);
    try std.testing.expect(!postSales(data[0 .. data.len - 1]));
}

// Sparse credit rows precede the invoice ledger. These are proposals, not
// bookings: the caller validates the shared bank and borrower at acceptance.
pub fn financeSales(input: []f64) bool {
    if (input.len == 0) return false;
    const prefix = if (input[0] < 0) 1 + (position(-input[0], input.len) orelse return false) else 0;
    if (prefix >= input.len) return false;
    const data = input[prefix..];
    const words = position(data[0], data.len) orelse return false;
    const credit = data[1..][0..words];
    if (credit.len >= 6 and credit[3] == -1 and !shareOpenings(credit)) return false;
    const sales = data[1 + words ..];
    if (credit.len == 0 and prefix == 0) return postSales(sales);
    if (sales.len < 2) return false;
    const size = position(sales[0], sales.len) orelse return false;
    const n = position(sales[1], size) orelse return false;
    const rows = sales[1..][0..size][1 + n ..];
    const stride = @sizeOf(Lot) / 8 + invoice_width;
    if (rows.len % stride != 0) return false;
    const split = rows.len / stride * invoice_width;
    const lots: []Lot = @ptrCast(rows[split..]);
    if (prefix != 0) {
        var rest = input[1..prefix];
        while (rest.len > 0) {
            if (rest.len < 33) return false;
            const i = position(rest[0], lots.len) orelse return false;
            const m = position(rest[1], 1 + (rest.len - 33) / 4) orelse return false;
            const o: *shipping_credit.Offer = @ptrCast(&rest[2]);
            const debts: []shipping_credit.Debt = @ptrCast(rest[33..][0 .. m * 4]);
            o.assess(debts);
            lots[i].s.external = o.limit;
            rest = rest[33 + 4 * m ..];
        }
    }
    return postFunded(sales, credit);
}
test "ground reservation uses the import book, same-date draw and payroll buffer" {
    var data: [54]f64 = @splat(0);
    data[0] = 40;
    data[3] = 100;
    data[7] = 4;
    data[9] = 1;
    data[10] = 12;
    data[16] = 4;
    data[20] = -16;
    data[21] = 5;
    data[22] = 2;
    data[28] = 1;
    data[33] = 9496.5;
    data[52] = 9496.5 + 270;
    data[53] = 4;
    var rest: []f64 = &data;
    const b = shipping_credit.Book.parse(&rest) orelse return error.Invalid;
    try std.testing.expectEqual(0, b.p.approved);
    data[20] = 1;
    rest = &data;
    _ = shipping_credit.Book.parse(&rest) orelse return error.Invalid;
    b.p.amount = 17;
    b.p.arrival = 9496.5 + 91;
    b.p.commit(b.draws);
    try std.testing.expectEqual(13, b.p.loan);
    try std.testing.expectEqual(27, b.p.reservation[0]);
    try std.testing.expectEqual(9496.5 + 270, b.p.due);
    try std.testing.expectEqual(17, b.p.balance);
    try std.testing.expectEqual(0, b.p.draw);
    var broken = [_]f64{ 1, 0 };
    try std.testing.expect(!financeSales(&broken));
}

test "two distinct buyers draw from the same last ten credits in invoice order" {
    var data: [2 + 67 * 2]f64 = @splat(0);
    data[0] = 1;
    const lots: []Lot = @ptrCast(data[2 + 2 * invoice_width ..]);
    var credit: [2 * (6 + 52)]f64 = @splat(0);
    for (lots, 0..) |*lot, j| {
        const s = &lot.s;
        s.eligible = 1;
        s.supply = 7;
        s.order = 7;
        s.unit = 1;
        s.budget = 20;
        s.capacity = 20;
        s.sent = 20;
        s.room = 20;
        s.policy = 20;
        s.net = 1;
        s.contract_limit = 20;
        s.export_limit = 20;
        lot.seller = -1;
        lot.buyer = -1;
        const row = credit[58 * j ..][0..58];
        row[0] = @floatFromInt(j);
        row[1] = if (j == 0) -1 else 0;
        row[6] = 10;
        row[9] = 100;
    }
    try std.testing.expect(clearFunded(&data, &credit));
    try std.testing.expectEqual(7, data[3]);
    try std.testing.expectEqual(3, data[3 + invoice_width]);
    try std.testing.expectEqual(0, credit[58 + 2]);
    try std.testing.expectEqual(10, credit[58 + 3]);
    credit[58 + 1] = 58;
    try std.testing.expect(!clearFunded(&data, &credit));
}

// A -1 in the first record's second bank output marks sparse inputs.
// Materialize immutable port snapshots before any reservation mutates a
// balance. Dynamic bank and borrower links are then applied by clearFunded.
// Links and snapshots are offsets within this ledger, never host pointers.
fn shareOpenings(credit: []f64) bool {
    const port = 52;
    var at: usize = 0;
    while (at < credit.len) {
        const rest = credit[at..];
        if (rest.len < 6 + port or rest[3] != -1) return false;
        const words = position(rest[5], rest.len - 5) orelse return false;
        if (words < port or (words - port) % 2 != 0) return false;
        const p = rest[6..][0..words];
        if (rest[4] != -1) {
            const first = position(rest[4], at) orelse return false;
            if (at - first < 6 + words or credit[first + 5] != rest[5] or credit[first + 4] != -1) return false;
            @memcpy(p, credit[first + 6 ..][0..words]);
        } else {
            if (rest[1] != -1) {
                const bank = position(rest[1], at) orelse return false;
                if (at - bank < 6 + port) return false;
                const q = credit[bank + 6 ..][0..port];
                @memcpy(p[0..6], q[0..6]);
                p[12] = q[12];
                p[15] = q[15];
                @memcpy(p[17..20], q[17..20]);
            }
            if (!shipping_credit.loadOpening(p)) return false;
            @memset(p[34..port], 0);
        }
        if (p[29] != 0 or p[28] * 2 + port != rest[5]) return false;
        at += 6 + words;
        if (rest[2] < 0) {
            if (credit.len - at < 4) return false;
            @memset(credit[at..][0..4], 0);
            at += 4;
        }
    }
    return true;
}

test "share immutable bank and maturity terms across interleaved borrowers in reused memory" {
    var credit: [60 + 58 + 64]f64 = @splat(-123);
    credit[0..6].* = .{ 0, -1, 0, -1, -1, 54 };
    @memset(credit[6..44], 0);
    credit[6] = 1234;
    credit[23] = 80;
    credit[34] = 1;
    credit[58..60].* = .{ 90, 7 };
    credit[60..66].* = .{ 1, 0, 0, -1, -1, 52 };
    @memset(credit[66 + 6 .. 66 + 38], 0);
    credit[66 + 7] = 9;
    credit[118..124].* = .{ 2, 60, -1, -1, 0, 54 };
    try std.testing.expect(shareOpenings(&credit));
    try std.testing.expectEqual(1234, credit[66]);
    try std.testing.expectEqual(80, credit[66 + 17]);
    try std.testing.expectEqual(9, credit[66 + 7]);
    try std.testing.expectEqual(0, credit[66 + 37]);
    try std.testing.expectEqualSlices(f64, credit[6..60], credit[124..178]);
    try std.testing.expect(!shareOpenings(credit[0..181]));
    credit[118 + 4] = 60;
    try std.testing.expect(!shareOpenings(&credit));
}

test "only remaining eligible destinations bid after an interposed flight" {
    var data: [1 + 2 * 16 + 1 + 2 + 3 * 6]f64 = @splat(0);
    data[0] = -2;
    data[1..23].* = .{
        1, 0, 3, 2, 0, 9, 10, 0, 9, 9, 0,
        1, 0, 3, 2, 0, 8, 10, 0, 8, 8, 1,
    };
    data[33..].* = .{
        15,
        2,
        0,
        100,
        0,
        0,
        1,
        1,
        3,
        0,
        0,
        0,
        -1,
        1,
        1,
        3,
        0,
        0,
        0,
        0,
        1,
    };
    try std.testing.expect(auction(&data));
    try std.testing.expectEqual(1, data[0]);
    try std.testing.expectEqual(-1, data[2]);
    try std.testing.expectEqual(0, data[13]);
    data[0] = -2;
    try std.testing.expect(!auction(data[0 .. data.len - 1]));
}
