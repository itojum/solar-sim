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
const Loan = extern struct { cash: f64, deposits: f64, loans: f64, funding: f64, idle: f64, amount: f64 };
fn lend(x: Loan) [3]f64 {
    const gap = @min(x.idle, @max(0, x.amount - @max(0, x.cash - 0.22 * x.deposits)));
    return .{ x.cash + gap - x.amount, x.loans + x.amount, x.funding + gap };
}
const Draw = extern struct { rate: f64, balance: f64, term: f64, other_rate: f64, amount: f64, other_term: f64 };
fn draw(x: Draw) [4]f64 {
    const balance = x.balance + x.amount;
    return .{ balance, balance, (x.rate * x.balance + x.other_rate * x.amount) / balance, @max(x.term, x.other_term) };
}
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
const Firm = extern struct {
    cash: f64,
    balance: f64,
    rate: f64,
    principal: f64,
    term: f64,
    missed: f64,
    overdue: f64,
    grace: f64,
    refinanced: f64,
    payroll: f64,
    disbursed: f64,
    deposits: f64,
    merchant_due: f64,
    arrears: f64,
    capacity: f64,
    profit: f64,
    trend: f64,
    bad: f64,
    bank: f64,
};
fn firm(x: Firm) [10]f64 {
    var l = x;
    const interest = l.balance * l.rate * (90.0 / 365.2425);
    const installment = l.principal / l.term;
    const due = @min(l.balance, installment + if (l.overdue < 0) installment * l.missed else l.overdue);
    const protected = @max(0, l.payroll - l.disbursed) + l.deposits + l.merchant_due;
    const liquid = if (l.arrears != 0) 0 else @max(0, l.cash - protected);
    const buffer = l.capacity * 0.12;
    const available = if (l.missed >= 3) liquid else @min(liquid, @max(0, l.cash - buffer * 0.5));
    const paid = @min(available, interest);
    const principal = @min(available - paid, due);
    l.cash -= paid + principal;
    l.bank += paid + principal;
    l.balance -= principal;
    l.overdue = @max(0, due - principal);
    if (paid + 1e-9 >= interest and l.overdue <= 1e-9) {
        l.missed = 0;
        l.overdue = 0;
    } else {
        const earnings = @min(l.profit, l.trend);
        const viable = l.arrears == 0 and l.bad == 0 and earnings > 0 and paid + 1e-9 >= interest;
        if (viable and l.grace == 0 and l.missed == 0) {
            l.grace = 1;
            l.overdue = 0;
        } else if (viable and l.refinanced == 0 and 3 * earnings >= interest + l.balance / (l.term + 4)) {
            l.principal = l.balance;
            l.term += 4;
            l.refinanced = 1;
            l.grace = 1;
            l.overdue = 0;
            l.missed = 0;
        } else l.missed += 1;
    }
    const surplus = if (l.arrears != 0) 0 else @max(0, l.cash - @max(buffer, protected));
    return .{ l.cash, l.balance, l.principal, l.term, l.missed, l.overdue, l.grace, l.refinanced, l.bank, surplus };
}

const Home = extern struct { balance: f64, rate: f64, principal: f64, missed: f64, bank: f64, groups: [4][3]f64 };
fn home(l: Home) [12]f64 {
    var free: f64 = 0;
    for (l.groups) |g| free += @max(0, g[0] - 2 * g[1]);
    const interest = l.balance * l.rate * (90.0 / 365.2425);
    const due = interest + @min(l.balance, l.principal / 80 * (1 + l.missed));
    const paid = @min(free, due);
    const missed = if (paid + 1e-9 < due) l.missed + 1 else 0;
    var out: [12]f64 = undefined;
    out[0..4].* = .{ l.balance - @max(0, paid - interest), missed, l.bank + paid, @floatFromInt(@intFromBool(missed < 4)) };
    for (l.groups, 0..) |g, i| {
        const surplus = @max(0, g[0] - 2 * g[1]);
        out[4 + 2 * i] = g[0] - if (paid > 0) surplus * paid / free else 0;
        out[5 + 2 * i] = g[2] - if (paid > 0) surplus * @min(interest, paid) / free else 0;
    }
    return out;
}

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
const Offer = extern struct {
    ask: f64,
    qty: f64,
    expenses: f64,
    retention: f64,
    risk: f64,
    bid: f64,
    grade: f64,
    duty: f64,
    fixed: f64,
    alternative: f64,
    cost: f64,
    freight: f64,
};
fn contract(x: Offer) [4]f64 {
    const reject = [_]f64{ 0, 0, 0, 0 };
    const arrival = x.qty * x.retention * (1 - x.risk);
    if (arrival <= 0) return reject;
    const floor = (x.ask * x.qty + x.expenses) / arrival;
    const bid = x.bid * @min(1, x.grade) / (1 + x.duty);
    if (!(floor < bid)) return reject;
    const price = if (x.fixed < 0) (floor + bid) / 2 else x.fixed;
    if (x.fixed >= 0 and (price <= floor or price > bid)) return reject;
    if (x.alternative >= 0 and price * (1 + x.duty) >= x.alternative * x.grade) return reject;
    return .{ price, x.cost * x.qty, x.cost * x.qty + x.expenses, x.freight * x.qty };
}
const Policy = extern struct {
    balance: f64,
    gdp: f64,
    dependency: f64,
    demand: f64,
    imports: f64,
    made: f64,
    capacity: f64,
    base: f64,
    unmet: f64,
    previous: f64,
    limit: f64,
};
fn duty(x: Policy) [1]f64 {
    const pressure = if (x.balance >= 0) 0 else if (x.gdp > 0) @min(1, -x.balance / (0.08 * x.gdp)) else 1;
    const need = @max(x.demand, x.imports);
    const spare = @max(0, x.capacity - @max(x.made, need - x.imports));
    const replace = if (x.imports > 0) @min(1, spare / x.imports) else 0;
    const shortage = if (need > 0) @max(0, 1 - x.capacity / need) else 0;
    const target = @min(x.dependency * (0.2 * pressure * replace - 0.85 * x.base * shortage), if (x.unmet > 0) -0.85 * x.base * x.unmet else std.math.inf(f64));
    const next = std.math.clamp(target, x.previous - 0.03, x.previous + 0.03);
    return .{@max(-x.base, @min(x.limit - x.base, next))};
}

const Frontier = extern struct {
    deposits: [5]f64,
    need: [5]f64,
    energy: f64,
    life: f64,
    mining: f64,
    navigation: f64,
    civilian: f64,
    habitat: f64,
    expansion: f64,
    radiation: f64,
    activity: f64,
    temp: f64,
    local: f64,
    trade: f64,
    occupied: f64,
    slots: f64,
    military: f64,
    reachable: f64,
};
fn frontier(x: Frontier) [2]f64 {
    var sum: f64 = 0;
    var best: f64 = -1;
    var resource: usize = 0;
    for (x.deposits, x.need, 0..) |d, n, i| {
        const value = @max(0, d - 0.9) * (0.35 + 2 * n);
        sum += value;
        if (value > best) {
            best = value;
            resource = i;
        }
    }
    const extraction = best + 0.22 * sum;
    const energy = x.deposits[2] + 0.19 * @max(0, x.energy - 2);
    const food = x.deposits[3] + 0.11 * (x.life - 1) * @max(0, 1 - x.deposits[3]);
    const value = if (x.civilian != 0) x.habitat * (0.25 + x.expansion / 200) + @min(x.deposits[0], energy, food) else 0.12 * x.mining;
    const supply = @max(0, 1 - energy) * 0.6 + if (x.civilian != 0) @max(0, 1 - food) * 0.45 else 0;
    const hazards = 0.1 * x.radiation + 0.055 * x.activity + @max(0, -x.temp - 80) / 360;
    const support = if (x.local != 0) 0.7 + x.trade / 240 else 0;
    const rivalry = x.occupied / x.slots * (x.military - 70) / 100;
    return .{ 1 + extraction + value + support + rivalry - supply - hazards - 0.16 * std.math.log1p(x.reachable) * (1 - 0.08 * (x.navigation - 1)), @floatFromInt(resource) };
}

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
fn fleet(x: []const f64, out: []f64) ?usize {
    if (x.len % 7 != 0 or out.len < 2) return null;
    var best = std.math.inf(f64);
    var ship: f64 = -1;
    var i: usize = 0;
    while (i < x.len) : (i += 7) {
        const v = x[i..][0..7];
        const risk = if (v[3] != 0) v[4] + 0.01 * v[5] + 0.03 * @max(0, v[6]) else 0;
        const cost = v[0] + v[1] + v[2] + risk;
        if (cost < best) {
            ship = @floatFromInt(i / 7);
            best = cost;
        }
    }
    out[0..2].* = .{ ship, if (ship < 0) 0 else best };
    return 2;
}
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
const Finance = extern struct { cash: f64, deposits: f64, idle: f64, equity: f64, loans: f64, stress: f64, late: f64, balance: f64, merchant: f64, imports: f64, sales: f64, outstanding: f64, crisis: f64, same_owner: f64, repaid: f64 };
fn credit(x: Finance) [1]f64 {
    if (x.late != 0) return .{0};
    const liquid = @max(0, @min(x.cash - 0.22 * x.deposits + x.idle, x.equity * 7 - x.loans));
    var limit = x.equity * 0.25;
    if (x.imports != 0) limit = @min(limit, x.balance - x.outstanding + @max(limit * 0.02, 1.5 * @max(0, x.sales)));
    if (x.crisis != 0) {
        if (x.same_owner == 0 or x.balance - x.merchant > 1e-8) return .{0};
        limit = @min(limit, x.repaid) * (1 - x.stress);
    }
    return .{@max(0, @min(liquid * (1 - x.stress), limit - x.balance))};
}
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
