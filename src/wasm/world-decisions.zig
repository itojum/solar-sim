const rules = @import("rules.zig");
// Offline replay of the decisions between market closings. Each record
// begins with a kind and payload length (both encoded as exact integers).
const transfer = @import("transfer.zig");
const std = @import("std");
const cap = 2097152;
var data: [cap]f64 = undefined;
var result: [cap]f64 = undefined;
export fn decisionInput() *[cap]f64 {
    return &data;
}
export fn decisionOutput() *[cap]f64 {
    return &result;
}
export fn decisionCapacity() usize {
    return cap;
}

const Bank = extern struct { cash: f64, loans: f64, funding: f64 };
pub const Banks = [256]Bank;
const Loan = rules.Loan;
const lend = rules.lend;
const Draw = rules.Draw;
const draw = rules.draw;
fn banking(comptime T: type, comptime evaluate: anytype, comptime field: []const u8, comptime column: usize, x: []const f64, out: []f64, banks: *Banks) ?usize {
    if (x.len != 1 + @sizeOf(T) / 8 or !(x[0] >= 0 and x[0] < banks.len and @floor(x[0]) == x[0])) return null;
    const id: usize = @intFromFloat(x[0]);
    var input = @as(*const T, @ptrCast(x[1..].ptr)).*;
    const bank = &banks[id];
    @field(input, field) += bank.cash;
    if (T == Loan or T == Finance) input.loans += bank.loans;
    if (T == Loan) input.funding += bank.funding;
    const values = evaluate(input);
    if (values.len > out.len) return null;
    @memcpy(out[0..values.len], &values);
    if (T == Finance) {
        bank.cash = input.cash;
        bank.loans = input.loans;
    } else bank.cash = values[column];
    if (T == Loan) {
        bank.loans = values[1];
        bank.funding = values[2];
    }
    return values.len;
}
const Firm = rules.Firm;
const firm = rules.firm;
const Home = rules.Home;
const home = rules.home;
const Lot = extern struct {
    qty: f64,
    days: f64,
    pending: f64,
    budget: f64,
    ask: f64,
    available: f64,
    maximum: f64,
    minimum: f64,
    resale: f64,
    loop: f64,
    own: f64,
    processed: f64,
    goal: f64,
    stock: f64,
    used: f64,
    made: f64,
    shortage: f64,
    contract: f64,
    convoy: f64,
    dock_bid: f64,
    dock_gap: f64,
    room: f64,
    ground: f64,
};
fn lot(x: Lot) [1]f64 {
    const limit = @min(x.maximum, x.available, x.budget / @max(0.001, x.ask));
    if (x.resale >= 0) return .{if (x.loop != 0) 0 else @max(0, @min(x.qty, x.resale, limit))};
    const net = if (x.own <= 0) x.used - x.made else if (x.processed != 0) @max(0, x.used - x.made + x.own) else @max(x.used, x.made);
    const use = net * x.days / 30;
    const most = @min(x.goal + x.own - x.stock + use - x.pending, limit);
    const want = @min(x.contract, @max(x.qty, use), @max(0, x.shortage + use), most);
    if (!(want > 0)) return .{0};
    if (x.dock_bid > 0) return .{@min(want, x.qty, x.dock_gap, x.room / x.dock_bid)};
    if (x.convoy != 0 or x.ground != 0) return .{if (x.convoy == 0 and x.days > 30) 0 else @min(want, x.qty)};
    return .{@max(want, @min(most, x.minimum))};
}
const Offer = rules.Offer;
const contract = rules.contract;
const Policy = rules.Policy;
const duty = rules.duty;
const Frontier = rules.Frontier;
const frontier = rules.frontier;
fn priority(scores: []const f64, a: f64, b: f64) bool {
    const i: usize = @intFromFloat(a);
    const j: usize = @intFromFloat(b);
    return scores[i] > scores[j] or (scores[i] == scores[j] and i < j);
}
fn bids(x: []const f64, out: []f64) ?usize {
    if (out.len < x.len) return null;
    const order = out[0..x.len];
    for (order, 0..) |*v, i| v.* = @floatFromInt(i);
    std.mem.sortUnstable(f64, order, x, priority);
    return x.len;
}
const fleet = rules.fleet;
fn run(comptime T: type, comptime evaluate: anytype, x: []const f64, out: []f64) ?usize {
    if (x.len != @sizeOf(T) / 8) return null;
    const values = evaluate(@as(*const T, @ptrCast(x.ptr)).*);
    if (values.len > out.len) return null;
    @memcpy(out[0..values.len], &values);
    return values.len;
}
const Sale = @import("market-arrivals.zig").Sale;
var offers: [16384]Sale = undefined;
pub var sales: [16384]Sale = undefined;
pub var sold: usize = 0;
pub const Accounts = [32768]f64;
pub fn replay(size: usize, banks: *Banks, accounts: *Accounts) ?usize {
    var scores: [128]f64 = undefined;
    var sites: usize = 0;
    var ground: ?Sale = null;
    var quoted: usize = 0;
    sold = 0;
    if (size > data.len) return null;
    // A conditional purchase reserves credit before funding the opposite
    // leg. Cancellation restores all three balances from before the draw.
    var checkpoint: [256]?Bank = @splat(null);
    var pos: usize = 0;
    var count: usize = 0;
    while (pos < size) {
        if (size - pos < 2) return null;
        const kind = data[pos];
        const len = data[pos + 1];
        pos += 2;
        if (!(len >= 0 and len <= @as(f64, @floatFromInt(size - pos)) and @floor(len) == len)) return null;
        const end = pos + @as(usize, @intFromFloat(len));
        var x: []const f64 = data[pos..end];
        // Reconstruct only external movements. Never mutate the input packet
        // so failed progress can be retried from its original checkpoint.
        var row: [20]f64 = undefined;
        var account: ?*f64 = null;
        if (kind == 1 or kind == 2 or kind == 5 or kind == 11) {
            const col: usize = if (kind == 5) 9 else if (kind == 1) 2 else 1;
            if (x.len < col + 3 or x.len > row.len + 2) return null;
            const n = x.len - 2;
            if (!(x[n] >= 0 and x[n] < accounts.len and @floor(x[n]) == x[n])) return null;
            account = &accounts[@intFromFloat(x[n])];
            @memcpy(row[0..n], x[0..n]);
            row[col] = account.?.* + row[col] + x[n + 1];
            x = row[0..n];
        }
        const out = result[count..];
        if (!(kind >= 1 and kind <= 19 and @floor(kind) == kind)) return null;
        const n = (switch (@as(u8, @intFromFloat(kind))) {
            1 => banking(Firm, firm, "bank", 8, x, out, banks),
            2 => banking(Home, home, "bank", 2, x, out, banks),
            3 => run(Lot, lot, x, out),
            4 => run(Offer, contract, x, out),
            5 => run(Policy, duty, x, out),
            6 => run(Frontier, frontier, x, out),
            7 => bids(x, out),
            8 => @import("navigation.zig").plan(x, out),
            9 => fleet(x, out),
            10 => banking(Loan, lend, "cash", 0, x, out, banks),
            11 => run(Draw, draw, x, out),
            12 => run(Ground, amount, x, out),
            13 => rank(x, out),
            14 => banking(Finance, credit, "cash", 0, x, out, banks),
            15, 16 => reservation(x, out, banks, &checkpoint, kind == 15),
            19 => blk: {
                if (x.len != 1 or x[0] != @as(f64, @floatFromInt(sites))) return null;
                const ordered = bids(scores[0..sites], out);
                sites = 0;
                break :blk ordered;
            },
            18 => @import("cruise.zig").freight(x, out),
            17 => blk: {
                if (sold >= sales.len) return null;
                if (x.len == 0) {
                    sales[sold] = ground orelse return null;
                    ground = null;
                } else {
                    if (x.len != 2 or !(x[0] >= 0 and x[0] < @as(f64, @floatFromInt(quoted)) and @floor(x[0]) == x[0])) return null;
                    const o = &offers[quoted - 1 - @as(usize, @intFromFloat(x[0]))];
                    if (o.price <= 0) return null;
                    sales[sold] = .{ .quantity = o.quantity, .price = o.price + x[1] };
                    o.price = 0;
                }
                if (!(sales[sold].quantity > 0 and sales[sold].price > 0 and std.math.isFinite(sales[sold].price))) return null;
                sold += 1;
                break :blk 0;
            },
            else => unreachable,
        }) orelse return null;
        if (kind == 6) {
            if (sites >= scores.len) return null;
            scores[sites] = out[0];
            sites += 1;
        }
        if (kind == 12) ground = .{ .quantity = out[0], .price = out[1] };
        if (kind == 4) {
            if (quoted >= offers.len) return null;
            offers[quoted] = .{ .quantity = x[1], .price = out[0] };
            quoted += 1;
        }
        for (out[0..n]) |value| if (!std.math.isFinite(value)) return null;
        if (account) |v| v.* = 0.0 + out[if (kind == 1) @as(usize, 1) else 0];
        count += n;
        pos = end;
    }
    return count;
}

test "priority preserves equal bids, shipment respects credit and the dock" {
    var order: [4]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 4), bids(&.{ 1, 5, 5, 3 }, &order).?);
    try std.testing.expectEqualSlices(f64, &.{ 1, 2, 3, 0 }, &order);
    var x = std.mem.zeroes(Lot);
    x.qty = 12;
    x.budget = 24;
    x.ask = 3;
    x.available = 20;
    x.maximum = 100;
    x.minimum = 5;
    x.resale = -1;
    x.goal = 12;
    x.shortage = 10;
    x.contract = 12;
    try std.testing.expectEqual(@as(f64, 8), lot(x)[0]);
    x.dock_bid = 4;
    x.dock_gap = 7;
    x.room = 16;
    try std.testing.expectEqual(@as(f64, 4), lot(x)[0]);
    x.dock_bid = 0;
    x.ground = 1;
    x.days = 31;
    try std.testing.expectEqual(@as(f64, 0), lot(x)[0]);
}

test "loan service protects deposits, defers once, then refinances" {
    var x = std.mem.zeroes(Firm);
    x.balance = 160;
    x.principal = 160;
    x.term = 16;
    x.cash = 80;
    x.deposits = 80;
    x.profit = 5;
    x.trend = 4;
    const first = firm(x);
    try std.testing.expectEqual(@as(f64, 1), first[6]);
    try std.testing.expectEqual(@as(f64, 0), first[7]);
    x.grace = 1;
    try std.testing.expectEqual(@as(f64, 20), firm(x)[3]);
    x.cash = 100;
    const paid = firm(x);
    try std.testing.expectEqual(@as(f64, 150), paid[1]);
    try std.testing.expectEqual(@as(f64, 10), paid[8]);
    try std.testing.expectEqual(@as(f64, 10), paid[9]);
}

test "mortgage uses household surplus proportionally and flags fourth miss" {
    var x = std.mem.zeroes(Home);
    x.balance = 800;
    x.principal = 800;
    x.groups[0] = .{ 15, 5, 0 };
    x.groups[1] = .{ 25, 5, 0 };
    const r = home(x);
    try std.testing.expectEqual(@as(f64, 790), r[0]);
    try std.testing.expectEqual(@as(f64, 12.5), r[4]);
    try std.testing.expectEqual(@as(f64, 17.5), r[6]);
    x.groups = std.mem.zeroes(@TypeOf(x.groups));
    x.missed = 3;
    try std.testing.expectEqual(@as(f64, 0), home(x)[3]);
}

test "reject incomplete records and unknown kinds" {
    var accounts = std.mem.zeroes(Accounts);
    var banks = std.mem.zeroes(Banks);
    data[0..3].* = .{ 1, 4, 0 };
    try std.testing.expect(replay(3, &banks, &accounts) == null);
    data[0..2].* = .{ 99, 0 };
    try std.testing.expect(replay(2, &banks, &accounts) == null);
    _ = transfer;
    _ = @import("market-arrivals.zig");
}

const Ground = extern struct { free: f64, left: f64, export_limit: f64, transport: f64, contract_limit: f64, room: f64, cash: f64, budget: f64, offer: f64, ask: f64, freight: f64, retained: f64, bid: f64, grade: f64, duty: f64, fixed: f64 };
fn amount(x: Ground) [2]f64 {
    const floor = (x.ask + x.freight) / x.retained;
    const bid = x.bid * @min(1, x.grade) / (1 + x.duty);
    const price = if (x.fixed < 0) (floor + bid) / 2 else x.fixed;
    if (!(floor < price and price <= bid)) return .{ 0, 0 };
    const unit = price * (1 + x.duty);
    const volume = @min(x.free, x.left, x.export_limit, x.transport, x.contract_limit, x.room);
    const ordinary = @max(0, @min(x.cash, x.budget));
    const extra = if (x.offer > 0) @min(x.offer, volume * unit - x.cash) else 0;
    return .{ @min(volume, (ordinary + extra) / unit), price };
}
fn earlier(keys: []const f64, a: f64, b: f64) bool {
    const i: usize = @intFromFloat(a);
    const j: usize = @intFromFloat(b);
    for (keys[3 * i ..][0..3], keys[3 * j ..][0..3]) |x, y| {
        if (x != y) return x < y;
    }
    return i < j;
}
fn rank(x: []const f64, out: []f64) ?usize {
    if (x.len % 3 != 0 or out.len < x.len / 3) return null;
    const order = out[0 .. x.len / 3];
    for (order, 0..) |*v, i| v.* = @floatFromInt(i);
    std.mem.sortUnstable(f64, order, x, earlier);
    return order.len;
}
const Finance = rules.Finance;
const credit = rules.credit;
fn reservation(x: []const f64, out: []f64, banks: *Banks, checkpoint: *[256]?Bank, cancel: bool) ?usize {
    if (x.len != (if (cancel) @as(usize, 1) else 4) or !(x[0] >= 0 and x[0] < banks.len and @floor(x[0]) == x[0])) return null;
    const id: usize = @intFromFloat(x[0]);
    const bank = &banks[id];
    if (!cancel) {
        bank.cash += x[1];
        bank.loans += x[2];
        bank.funding += x[3];
        checkpoint[id] = bank.*;
        return 0;
    }
    if (out.len < 3) return null;
    bank.* = checkpoint[id] orelse return null;
    checkpoint[id] = null;
    out[0..3].* = .{ bank.cash, bank.loans, bank.funding };
    return 3;
}

test "conditional purchase returns cash, principal and funding on rejection" {
    var accounts = std.mem.zeroes(Accounts);
    var banks = std.mem.zeroes(Banks);
    data[0..18].* = .{ 16, 4, 0, 12, 2, 5, 10, 7, 0, 0, 50, 0, 0, 20, 8, 15, 1, 0 };
    try std.testing.expectEqual(@as(usize, 6), replay(18, &banks, &accounts).?);
    try std.testing.expectEqualSlices(f64, &.{ 11, 10, 12, 12, 2, 5 }, result[0..6]);
}

test "surface matches use delivered cost, days, port then stable order" {
    var out: [4]f64 = undefined;
    try std.testing.expectEqual(@as(usize, 4), rank(&.{ 5, 1, 3, 5, 1, 2, 5, 1, 2, 4, 3, 4 }, &out).?);
    try std.testing.expectEqualSlices(f64, &.{ 3, 1, 2, 0 }, &out);
}

test "surface clearing consumes its computed price and quantity only once" {
    var accounts = std.mem.zeroes(Accounts);
    var banks = std.mem.zeroes(Banks);
    // Delivered ask 4, bid 12. Cash 40 buys five of the available ten.
    data[0..22].* = .{ 12, 16, 10, 10, 10, 10, 10, 10, 40, 100, 0, 3, 1, 1, 12, 1, 0, -1, 17, 0, 17, 0 };
    try std.testing.expectEqual(@as(usize, 2), replay(20, &banks, &accounts).?);
    try std.testing.expectEqual(Sale{ .price = 8, .quantity = 5 }, sales[0]);
    try std.testing.expect(replay(22, &banks, &accounts) == null);
    data[0..2].* = .{ 17, 0 };
    try std.testing.expect(replay(2, &banks, &accounts) == null);
}

test "successive draws start with outstanding principal plus external repayments" {
    var accounts = std.mem.zeroes(Accounts);
    var banks = std.mem.zeroes(Banks);
    data[0..10].* = .{ 11, 8, 0, 0, 16, 0.04, 150, 16, 3, 0 };
    try std.testing.expectEqual(@as(usize, 4), replay(10, &banks, &accounts).?);
    data[0..10].* = .{ 11, 8, 0.04, -50, 16, 0.06, 100, 16, 3, 0 };
    try std.testing.expectEqual(@as(usize, 4), replay(10, &banks, &accounts).?);
    try std.testing.expectEqual(@as(f64, 200), accounts[3]);
    try std.testing.expectApproxEqAbs(@as(f64, 0.05), result[2], 1e-12);
}
