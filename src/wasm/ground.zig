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

// Positive orders only, grouped by depot in catalogue order. Reserve a
// proportional share of limited credit after applying the regional caps.
pub fn budget(x: []const f64, out: []f64) usize {
    if (x.len % 6 != 0 or x.len / 6 * 3 > out.len) return 0;
    var start: usize = 0;
    var total: f64 = 0;
    var k: usize = 0;
    var j: usize = 0;
    while (j < x.len) : (j += 6) {
        const amount = x[j] * x[j + 2];
        const bid = @min(x[j + 1], x[j + 3]);
        out[k..][0..3].* = .{ amount, bid, -1 };
        total += amount * bid;
        k += 3;
        if (x[j + 4] == 0) continue;
        const cash = x[j + 5];
        if (total > cash) {
            const share = cash / total;
            var r = start;
            while (r < k) : (r += 3) out[r + 2] = share * out[r] * out[r + 1];
        }
        start = k;
        total = 0;
    }
    if (start != k) return 0;
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
}

// Snapshot a shortage immediately after each auction. Pooled regions use
// three passes (stock, outstanding orders, redistribution). Normally they
// all run in one call. For oversized regions the host passes the three
// partial totals between blocks in exactly the same order.
pub fn gaps(x: []const f64, out: []f64) usize {
    var j: usize = 0;
    var k: usize = 0;
    while (j < x.len) {
        if (x.len - j < 6 or out.len - k < 3) return 0;
        const phase = x[j];
        const need = x[j + 1];
        var missing = x[j + 2];
        var uncovered = x[j + 3];
        var spare = x[j + 4];
        const count = x[j + 5];
        j += 6;
        if (!(count >= 1 and count <= 4096 and count == @floor(count))) return 0;
        const n: usize = @intFromFloat(count);
        if (x.len - j < n * 6 or out.len - k < 3 + n * 3) return 0;
        const rows = x[j..][0 .. n * 6];
        if (need > 0 and (phase == 0 or phase == 1)) {
            for (0..n) |i| missing -= rows[i * 6 + 2] + rows[i * 6 + 3];
        }
        const pooled = need > 0 and missing > 0;
        for (0..n) |i| {
            const r = rows[i * 6 ..][0..6];
            const use = @min(r[0], r[1]);
            const gap = if (pooled) missing * (@max(0, use) / need) else if (need == 0 and r[0] > 0) @max(0, use - r[2] - r[3]) else 0;
            if (!pooled and gap == 0) {
                out[k + 3 + i * 3 ..][0..3].* = .{ 0, r[4], r[5] };
                continue;
            }
            const difference = gap - r[5];
            if (pooled and (phase == 0 or phase == 2)) {
                if (difference > 0) uncovered += difference else spare -= difference;
            }
            out[k + 3 + i * 3 ..][0..3].* = .{ gap, r[4] + @max(0, difference), @max(r[5], gap) };
        }
        if ((phase == 0 or phase == 3) and uncovered > 0 and spare > 0) {
            const transfer = @min(1, uncovered / spare);
            for (0..n) |i| {
                const r = out[k + 3 + i * 3 ..][0..3];
                const moved = (r[2] - r[0]) * transfer;
                r[1] -= moved;
                r[2] -= moved;
            }
        }
        out[k..][0..3].* = .{ missing, uncovered, spare };
        j += n * 6;
        k += 3 + n * 3;
    }
    for (out[0..k]) |v| if (!std.math.isFinite(v)) return 0;
    return k;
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
test "cap the regional bid before reserving a share of cash" {
    var out: [9]f64 = undefined;
    const rows = [_]f64{ 4, 8, 0.5, 5, 0, 0, 2, 5, 1, 5, 1, 10, 1, 5, 1, 5, 1, 5 };
    try std.testing.expectEqual(@as(usize, 9), budget(&rows, &out));
    try std.testing.expectEqual([9]f64{ 2, 5, 5, 2, 5, 5, 1, 5, -1 }, out);
}
test "transfer a warehouse order before adding uncovered industrial losses" {
    var out: [9]f64 = undefined;
    const rows = [_]f64{ 0, 10, 10, 0, 0, 2, 10, 100, 0, 1, 0, 0, 0, 100, 3, 0, 4, 4 };
    try std.testing.expectEqual(@as(usize, 9), gaps(&rows, &out));
    try std.testing.expectEqual([9]f64{ 6, 6, 4, 6, 6, 6, 0, 0, 0 }, out);
}
test "depot order is conserved across gap pass boundaries" {
    var out: [6]f64 = undefined;
    var row = [_]f64{ 1, 10, 10, 0, 0, 1, 10, 100, 0, 1, 0, 0 };
    const warehouse = [_]f64{ 0, 100, 3, 0, 4, 4 };
    const machine = row[6..12].*;
    for (1..4) |pass| {
        row[0] = @floatFromInt(pass);
        for ([_][6]f64{ machine, warehouse }, 0..) |depot, i| {
            row[6..12].* = depot;
            try std.testing.expectEqual(@as(usize, 6), gaps(&row, &out));
            row[2..5].* = out[0..3].*;
            if (pass == 3) try std.testing.expectEqual(if (i == 0) [3]f64{ 6, 6, 6 } else [3]f64{ 0, 0, 0 }, out[3..6].*);
        }
    }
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
var ladder: Ladder = .{};
// New ladders start at offset zero. Only one fallback can move to the
// front. Even an exhausted fallback counts towards the alternate cursor.
pub fn round(x: []const f64, out: []f64) usize {
    if (x.len % 9 != 0 or out.len < x.len / 9 * 2) return 0;
    var k: usize = 0;
    var j: usize = 0;
    while (j < x.len) : (j += 9) {
        const r = x[j..][0..9];
        const pos = r[1];
        if (r[0] != 0) ladder = .{ .first = r[5], .days = r[6], .premium = if (pos == 0) r[4] else 0 };
        if (pos == 1 and r[8] > ladder.first * 1.08 * 1.01) ladder.premium = 0;
        const available = r[2] > 0 and r[3] > 0;
        if (pos > 0 and ladder.premium != 0 and ladder.promoted < 0 and r[5] <= ladder.first * (1 + ladder.premium) and r[7] != 0 and r[6] <= ladder.days + 30) {
            ladder.promoted = pos;
            if (available) {
                ladder.selected = 0;
            } else if (ladder.selected >= 0) ladder.selected += 1;
        }
        if (available and ladder.selected < 0) ladder.selected = pos;
        out[k..][0..2].* = .{ ladder.promoted, ladder.selected };
        k += 2;
    }
    return k;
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
fn sale(s: Sale) [invoice_width]f64 {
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
pub fn settle(x: []const f64, out: []f64) usize {
    const width = @sizeOf(Sale) / 8;
    if (x.len % width != 0 or out.len < x.len / width * invoice_width) return 0;
    var k: usize = 0;
    var j: usize = 0;
    while (j < x.len) : (j += width) {
        const s: *const Sale = @ptrCast(&x[j]);
        const result = sale(s.*);
        for (result) |v| if (!std.math.isFinite(v)) return 0;
        out[k..][0..invoice_width].* = result;
        k += invoice_width;
    }
    return k;
}

test "rank by group, price, arrival, lexical endpoint and initial position" {
    var out: [5]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 5), rank(&.{ 1, 1, 1, 1, 0, 9, 8, 1, 0, 9, 7, 1, 0, 9, 7, 1, 0, 9, 7, 0 }, &out));
    try std.testing.expectEqual([5]f64{ 4, 2, 3, 1, 0 }, out);
}
test "a risk alternative moves before the cheapest source, never ahead of its own delivery window" {
    var out: [4]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 4), round(&.{ 1, 0, 2, 4, 0.08, 100, 5, 0, 100, 0, 1, 2, 4, 0, 101, 36, 1, 101 }, &out));
    try std.testing.expectEqual([4]f64{ -1, 0, -1, 0 }, out);
    try std.testing.expectEqual(@as(usize, 4), round(&.{ 0, 2, 2, 0, 0, 103, 35, 1, 103, 1, 2, 1, 2, 0, 103, 35, 1, 103 }, &out));
    try std.testing.expectEqual([4]f64{ 2, 1, -1, 2 }, out);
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
    var out: [invoice_width]f64 = undefined;
    const data: *const [@sizeOf(Sale) / 8]f64 = @ptrCast(&x);
    try std.testing.expectEqual(@as(usize, invoice_width), settle(data, &out));
    try std.testing.expectEqual([2]f64{ 0, 0 }, out[0..2].*);
    x.approved = 10;
    try std.testing.expectEqual(@as(usize, invoice_width), settle(data, &out));
    try std.testing.expectEqual([invoice_width]f64{ 1, 4, 8, 8, 91, 6, 5, 0, 8, 4, 1, 5, 2, 6, 5, 0 }, out);
    x.closed = 1;
    x.used = 2;
    x.bid = 9;
    x.local_price = 8;
    x.landed = 2;
    x.relief = 1;
    x.maintenance = 3;
    x.relief_cash = 10;
    try std.testing.expectEqual([3]f64{ 0, 12, 18 }, sale(x)[0..3].*);
}
pub fn rankLedger(data: []f64) bool {
    if (data.len % 5 != 0) return false;
    const n = data.len / 5;
    return rank(data[n..], data[0..n]) == n;
}
pub fn salesLedger(data: []f64) bool {
    const record = @sizeOf(Sale) / 8 + invoice_width;
    if (data.len % record != 0) return false;
    const n = data.len / record * invoice_width;
    return settle(data[n..], data[0..n]) == n;
}
