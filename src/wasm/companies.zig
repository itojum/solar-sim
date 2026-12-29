// Monthly company accounts. Keep branch order: forward for reports,
// reverse for cash transfers. Excess rows carry the unrounded totals.
const std = @import("std");

const Line = extern struct {
    sales: f64,
    result: f64,
    weight: f64,
    active: f64,
    employer: f64,
    profit: f64,
    workers: f64,
    own_workers: f64,
    specialty: f64,
    research: f64,
    cost: f64,
    own_cost: f64,
};

fn rows(comptime T: type, a: []const f64) ?[]const T {
    if (a.len % (@sizeOf(T) / 8) != 0) return null;
    return std.mem.bytesAsSlice(T, std.mem.sliceAsBytes(a));
}

pub fn report(a: []const f64, out: []f64) usize {
    if (a.len < 11 or out.len < 9) return 0;
    const lines = rows(Line, a[11..]) orelse return 0;
    // sales, operating profit, tax, research, workers, specialty sales
    @memcpy(out[0..6], a[0..6]);
    for (lines) |l| {
        const share = if (l.active > 0) l.weight / (10 * l.active) else 0;
        out[0] += l.sales;
        out[1] += l.result;
        out[2] += if (l.employer != 0) @max(0, l.result) * a[6] else @max(0, l.profit) * a[6] * share;
        if (l.research != 0) out[3] += if (l.own_cost != 0) l.cost else l.cost * share;
        out[4] += if (l.own_workers != 0) l.workers else l.workers * share;
        if (l.specialty != 0) out[5] += l.sales;
    }
    out[6] = a[7] - a[8];
    out[7] = out[1] - out[2] - out[6];
    out[8] = assessment(out[0], out[4], a[9], a[10]);
    return 9;
}

pub fn assessment(turnover: f64, workers: f64, capital: f64, cash: f64) f64 {
    const sales = @max(0, turnover);
    const basic = @min(capital * 0.001, sales * 0.01);
    const fee = if (workers <= 100000) basic else basic + sales * (0.0005 * @min(8, @log2(workers / 100000)));
    return @max(0, @min(cash, fee));
}

const Funds = extern struct {
    reserves: f64,
    payroll: f64,
    capacity: f64,
    customer: f64,
    merchant: f64,
    advanced: f64,
    float: f64,
    blocked: f64,

    fn free(s: Funds, payment: f64, invest: bool) f64 {
        if (invest and s.blocked != 0) return 0;
        const buffer = if (invest) @max(s.payroll, 0.45 * s.capacity) else 0;
        return @max(0, s.reserves - payment - buffer - s.customer - s.merchant - @max(s.advanced, s.float));
    }
};
pub const Branch = extern struct {
    current: f64,
    valid: f64,
    stopped: f64,
    result: f64,
    units: f64,
    due: f64,
    working: f64,
    next: f64,
    held: f64,
    defaulted: f64,
    missed: f64,
    arrears: f64,
    losses: f64,
    cost: f64,
    profit: f64,
    employer: f64,
    bridge: f64,
    unpaid: f64,
    paid: f64,
    shortage: f64,
    made: f64,
    sales: f64,
    shop: Funds,
    staff: Funds,

    fn available(b: Branch, payment: f64) f64 {
        const free = @max(0, b.shop.free(payment, b.employer == 0) - b.bridge);
        return if (b.employer == 0) free else @min(free, b.staff.free(payment, true));
    }
};

// The host ends a batch before any withdrawal can change the next
// branch's funding (loan settlement and operator credit use other books).
pub fn settle(a: []const f64, out: []f64) usize {
    return settleAfterFee(a, out, 0, -1);
}

fn settleAfterFee(a: []const f64, out: []f64, fee: f64, home: f64) usize {
    if (a.len < 4) return 0;
    const branches = rows(Branch, a[4..]) orelse return 0;
    const size = 7 + 9 * branches.len;
    if (out.len < size) return 0;
    var cash = a[0] - fee;
    var received = a[1];
    var income = a[2] - fee;
    const distressed = a[3] != 0;
    @memset(out[3..7], 0);
    for (branches, 0..) |branch, i| {
        var b = branch;
        // Management fees belong to the cooperative, never its tenant.
        if (home == @as(f64, @floatFromInt(i))) b.shop.reserves += fee;
        const valid = b.valid != 0;
        if (valid and b.stopped == 0) {
            out[3] = 1;
            if (b.unpaid != 0) {
                out[4] += 1;
            } else if (b.paid >= b.staff.payroll and b.staff.payroll != 0) out[5] += 1;
            if (b.shortage != 0 and b.made > 0 and b.sales > 0 and b.result <= 0) out[6] += 1;
        }
        const move = valid and (b.stopped == 0 or b.result != 0 or b.due != 0);
        var due = b.due;
        var working = b.working;
        var held = b.held;
        var payment: f64 = 0;
        var remitted: f64 = 0;
        if (move) {
            due += if (b.result > 0) 0.5 * b.result else b.result;
            payment = if (due > 0) @min(b.available(0), due) else -@min(cash + working, -due);
            due -= payment;
            const reserve = @min(@max(0, payment), @max(0, b.next - held));
            held += reserve;
            const paid = payment - reserve;
            const buffer = if (b.employer != 0) 0 else b.shop.payroll * b.units / 10;
            working = @max(0, @min(buffer, b.working + paid));
            const net = paid + b.working - working;
            remitted = @max(0, @min(net, payment));
            cash += net;
            received += net;
            income += net;
        }
        const solvent = valid and b.missed == 0 and b.arrears == 0 and cash > 0 and !distressed;
        var losses = if (b.defaulted != 0 or !solvent or b.result <= 0) b.losses + 1 else 0;
        const exit = b.defaulted != 0 or losses >= 12 or b.current == 0;
        const proceeds = if (exit and valid) @min(b.available(payment), @max(0, b.cost * 0.5 + due)) else 0;
        if (!exit and b.stopped != 0 and solvent and b.profit > 0) losses = 0;
        out[7 + 9 * i ..][0..9].* = .{ @floatFromInt(@intFromBool(move)), payment, due, working, held, remitted, losses, @floatFromInt(@intFromBool(exit)), proceeds };
    }
    out[0..3].* = .{ cash, received, income };
    return size;
}

pub const Closing = extern struct {
    cash: f64,
    debt: f64,
    capital: f64,
    active: f64,
    score: f64,
    unpaid: f64,
    paid: f64,
    relief: f64,
    supplied: f64,
    missed: f64,
    fulfilled: f64,
};
pub fn finish(c: Closing) [2]f64 {
    const amount = @max(0, c.cash - c.debt - (if (c.active != 0) 2 * c.capital else 0));
    const pay: f64 = if (c.unpaid != 0) -2 else if (c.paid != 0) 0.15 else 0;
    const service = @min(1, c.relief) + @as(f64, if (c.supplied != 0) 0.5 else 0);
    const contracts: f64 = if (c.missed != 0) -2 else if (c.fulfilled != 0) 1 else 0;
    const score = 50 + 0.96 * (c.score - 50) + @max(-3, @min(2, pay + service + contracts));
    return .{ amount, @max(0, @min(100, @round(score * 100) / 100)) };
}

const Performance = extern struct { profit: f64, sales: f64, paid: f64, made: f64, target: f64, service: f64 };
pub fn sample(a: []const f64, out: []f64) usize {
    if (a.len < 9 or out.len < 10) return 0;
    const branches = rows(Performance, a[9..]) orelse return 0;
    @memcpy(out[0..5], a[0..5]);
    for (branches) |b| {
        out[0] += b.profit;
        out[1] += b.sales;
        out[2] += b.paid;
        out[3] += if (b.target > 0) @min(1, b.made / b.target) else @as(f64, if (b.service != 0 and b.sales > 0) 1 else 0);
        out[4] += 1;
    }
    const cash = a[5] - a[6];
    out[5..10].* = .{ if (out[1] > 0) @max(-1, @min(1, out[0] / out[1])) else 0, out[2] / @max(out[4], 1), out[3] / @max(out[4], 1), @max(0, @min(1, cash / a[7])), @max(0, @min(cash - a[7] * 0.25, a[8] * 0.1)) };
    return 10;
}

test "company reports track employer and fractional lines before closing" {
    var out: [9]f64 = undefined;
    const a = [_]f64{
        0,  0,  0,  0, 0, 0,  0.2,    3,      2, 100, 50,
        40, 10, 5,  1, 0, 20, 200000, 0,      1, 0,   0,
        0,  60, 20, 2, 1, 1,  50,     100000, 1, 0,   1,
        7,  1,
    };
    try std.testing.expectEqual(9, report(&a, &out));
    try std.testing.expectEqualSlices(f64, &.{ 100, 30, 6, 7, 200000, 40, 1, 23, @as(f64, 0.1) + 0.05 }, &out);
    try std.testing.expectEqual(0, report(a[0..12], &out));
}

test "loan reserves come before payroll and an earlier loss uses remaining cash" {
    var out: [25]f64 = undefined;
    var a: [80]f64 = @splat(0);
    a[0] = 2;
    const b = @as(*[2]Branch, @ptrCast(&a[4]));
    for (b) |*line| {
        line.current = 1;
        line.valid = 1;
        line.units = 5;
    }
    b[0].shop.reserves = 100;
    b[0].shop.payroll = 6;
    b[0].result = 20;
    b[0].next = 4;
    b[0].held = 1;
    b[1].result = -8;
    b[1].losses = 11;
    try std.testing.expectEqual(25, settle(&a, &out));
    try std.testing.expectEqualSlices(f64, &.{ 0, -2, -2, 1, 0, 0, 0, 1, 10, 0, 3, 4, 4, 0, 0, 0, 1, -6, -2, 0, 0, 0, 12, 1, 0 }, &out);
    try std.testing.expectEqual(0, settle(&a, out[0..24]));
}

test "monthly performance and cooperative distribution" {
    var out: [10]f64 = undefined;
    try std.testing.expectEqual(10, sample(&.{ 0, 0, 0, 0, 0, 35, 5, 40, 20, 4, 8, 1, 2, 4, 0, 0, 0, 0, 0, 0, 0 }, &out));
    try std.testing.expectEqualSlices(f64, &.{ 0.5, 0.5, 0.25, 0.75, 2 }, out[5..]);
    const result = finish(.{ .cash = 105, .debt = 5, .capital = 40, .active = 1, .score = 50, .unpaid = 1, .paid = 2, .relief = 0, .supplied = 0, .missed = 1, .fulfilled = 1 });
    try std.testing.expectEqualSlices(f64, &.{ 20, 47 }, &result);
}

// A peer group normally fits in one batch. Larger groups accumulate sums
// in the original order, then score each batch against the same group.
pub fn rate(a: []const f64, out: []f64) usize {
    if (a.len < 6 or a[1] < 3 or (a.len - 6) % 48 != 0) return 0;
    const n = (a.len - 6) / 48;
    if (out.len < 4 + 4 * n) return 0;
    @memcpy(out[0..4], a[2..6]);
    for (0..n) |k| {
        const row = out[4 + 4 * k ..][0..4];
        @memset(row, 0);
        for (0..12) |month| {
            for (0..4) |i| row[i] += a[6 + 48 * k + 4 * month + i];
        }
        for (0..4) |i| {
            row[i] /= 12;
            if (a[0] != 2) out[i] += row[i];
        }
    }
    if (a[0] == 1) return 4;
    for (out[0..4]) |*value| value.* /= a[1];
    for (0..n) |k| {
        const row = out[4 + 4 * k ..][0..4];
        var key: usize = 0;
        var largest: f64 = 0;
        var sum: f64 = 0;
        for (0..4) |i| {
            const delta = row[i] - out[i];
            sum += delta;
            if (@abs(delta) > @abs(largest)) {
                key = i;
                largest = delta;
            }
        }
        row.* = .{ @floatFromInt(key), largest, @max(0, @min(100, @round(50 + sum * 25))), 0 };
    }
    return 4 + 4 * n;
}

test "peer scoring preserves first metric on a tie" {
    var input: [150]f64 = @splat(0);
    input[1] = 3;
    for (0..12) |m| {
        input[6 + 48 * 2 + 4 * m] = 0.75;
        input[7 + 48 * 2 + 4 * m] = 0.75;
    }
    var out: [16]f64 = undefined;
    try std.testing.expectEqual(16, rate(&input, &out));
    try std.testing.expectEqualSlices(f64, &.{ 0, 0.5, 75 }, out[12..15]);
}

// Aid comes from realized earnings. Subtract each transfer from the remaining
// amount in cohort order, so the final household receives the exact balance.
// A negative output means no posting (preserve unset companyTransfer).
fn distribute(amount: f64, population: []const f64, payments: []f64) f64 {
    @memset(payments, -1);
    if (!(amount > 0)) return 0;
    var people: f64 = 0;
    for (population) |p| people += p;
    var left = amount;
    for (population, payments) |p, *payment| {
        if (!(people > 0)) break;
        if (p == 0) continue;
        payment.* = left * (p / people);
        left -= payment.*;
        people -= p;
    }
    return amount - left;
}

// Standalone path for partial closings (withdrawals, old records, or
// companies larger than the shared scratch buffer).
pub fn relief(a: []const f64, out: []f64) usize {
    if (a.len < 4 or out.len < 2 or !(a[0] > 0 and a[1] > 0)) return 0;
    var aid = a[3];
    var i: usize = 4;
    var j: usize = 2;
    while (i < a.len) {
        if (i + 2 > a.len) return 0;
        const count = a[i + 1];
        if (!(count >= 0 and count <= 4096 and count == @floor(count))) return 0;
        const n: usize = @intFromFloat(count);
        if (i + 2 + n > a.len or j + n > out.len) return 0;
        aid += distribute(a[0] * (a[i] / a[1]) * a[2] * 0.0005, a[i + 2 ..][0..n], out[j..][0..n]);
        i += 2 + n;
        j += n;
    }
    out[0..2].* = .{ aid, aid / (0.05 * a[0]) / 3 };
    return j;
}

// Input per firm: 11 header words, report, reverse-order cash transfers,
// then the four household strata per site in original acquisition order.
// Firms in one batch cannot draw on the same shop or enter liquidation.
pub fn close(input: []const f64, output: []f64) usize {
    var a = input;
    var out = output;
    while (a.len > 0) {
        if (!(a[0] >= 1 and a[0] <= 4096 and a[0] == @floor(a[0]))) return 0;
        const n: usize = @intFromFloat(a[0]);
        const size = 26 + 54 * n;
        const written = 21 + 13 * n;
        if (a.len < size or out.len < written) return 0;
        const r = a[11..][0 .. 11 + 12 * n];
        const s = a[22 + 12 * n ..][0 .. 4 + 38 * n];
        const population = a[26 + 50 * n ..][0 .. 4 * n];
        if (report(r, out) != 9) return 0;
        if (a[1] == -2) out[8] = 0;
        const fee = out[8];
        const transfers = out[9..][0 .. 7 + 9 * n];
        if (settleAfterFee(s, transfers, fee, a[1]) != transfers.len) return 0;
        const final = out[16 + 9 * n ..][0..5];
        const payments = out[21 + 9 * n ..][0 .. 4 * n];
        var eligible = s[3] == 0;
        var total: f64 = 0;
        for (0..n) |i| {
            const branch = transfers[7 + 9 * (n - 1 - i) ..][0..9];
            if (branch[7] != 0) return 0;
            if (branch[6] != 0) eligible = false;
            total += branch[5];
        }
        const budget = @max(0, transfers[0] - r[9] * 0.25 - a[3]);
        const base = @min(out[7] - fee, transfers[2], budget);
        var aid: f64 = 0;
        var evidence: f64 = 0;
        const sharing = eligible and base > 0 and total > 0;
        @memset(payments, -1);
        if (sharing) {
            for (0..n) |i| {
                const remitted = transfers[7 + 9 * (n - 1 - i) + 5];
                if (remitted == 0) continue;
                aid += distribute(base * (remitted / total) * a[2] * 0.0005, population[4 * i ..][0..4], payments[4 * i ..][0..4]);
            }
            if (aid > 0) evidence = aid / (0.05 * base) / 3;
        }
        const result = finish(.{
            .cash = transfers[0] - aid,
            .debt = a[3],
            .capital = r[9],
            .active = 1,
            .score = a[4],
            .unpaid = a[5] + transfers[4],
            .paid = a[6] + transfers[5],
            .relief = a[7] + evidence,
            .supplied = a[8] + transfers[6],
            .missed = a[9],
            .fulfilled = a[10],
        });
        final.* = .{ @floatFromInt(@intFromBool(sharing)), aid, evidence, result[0], result[1] };
        out = out[written..];
        a = a[size..];
    }
    return output.len - out.len;
}

test "joint closing consumes cooperative fee before cash transfer and distributes emergency relief" {
    var input: [80]f64 = @splat(0);
    input[0..5].* = .{ 1, 0, 100, 0, 50 };
    input[17] = 0.2;
    input[20..22].* = .{ 100, 100 };
    input[22..26].* = .{ 40, 20, 10, 1 };
    input[27] = 20;
    input[34] = 100;
    input[38..42].* = .{ 1, 1, 0, 20 };
    input[60] = 5;
    input[76..80].* = .{ 1, 1, 1, 1 };
    var out: [34]f64 = undefined;
    try std.testing.expectEqual(34, close(&input, &out));
    try std.testing.expectEqual(5.1, out[17]);
    try std.testing.expectEqual(0.25, out[26]);
    try std.testing.expectEqual(0.0625, out[30]);
    try std.testing.expectEqual(0, close(input[0..79], &out));
    try std.testing.expectEqual(6, relief(&.{ 5, 5.1, 100, 0, 5.1, 4, 1, 1, 1, 1 }, &out));
    try std.testing.expectEqual(0.25, out[0]);
}
