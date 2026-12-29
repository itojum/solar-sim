// Packed in plotWasm.ts. One row per workshop followed by its lots and
// outstanding loans. Cash already paid to an employer stays on its own book.
const std = @import("std");
pub const Site = extern struct {
    kind: f64,
    lots: f64,
    loans: f64,
    item: f64,
    active: f64,
    streak: f64,
    pledged: f64,
    bridge: f64,
    book: f64,
    capacity: f64,
    capital: f64,
    made: f64,
    sales: f64,
    profit: f64,
    sold_cost: f64,
    loss: f64,
    accounts: f64,
    payroll: f64,
    operating: f64,
    closed: f64,
    imports: f64,
    remote_in: f64,
    remote_out: f64,
    clients: f64,
    produced: f64,
    track: f64,
    last: f64,
    units: f64,
    months: f64,
    accumulated: f64,
    known: f64,
    turnover: f64,
    completed: f64,
    annual: f64,
    earnings: f64,
};
pub const Lot = extern struct {
    owner: f64,
    units: f64,
    weight: f64,
    stopped: f64,
    saving: f64,
    strike: f64,
    employer: f64,
    arrears: f64,
    operating: f64,
    payroll: f64,
    revenue: f64,
    margin: f64,
    made: f64,
    sales: f64,
    result: f64,
    working: f64,
};
const Loan = extern struct { balance: f64, bridge: f64 };

fn take(comptime T: type, input: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(input.len / width)) and n == @floor(n))) return null;
    const length = @as(usize, @intFromFloat(n)) * width;
    const items: []T = @ptrCast(input.*[0..length]);
    input.* = input.*[length..];
    return items;
}

pub fn allocate(s: *Site, lots: []Lot) bool {
    const total = s.active * 10;
    if (lots.len == 1 and total == 10) {
        lots[0].made = s.made;
        lots[0].sales = s.sales;
        lots[0].result = s.profit;
        return true;
    }
    const goods = s.item >= 0;
    const shared = goods and lots.len > 1;
    var employers = shared;
    var weight: f64 = 0;
    for (lots) |*l| {
        if (l.employer == 0) employers = false;
        l.working = if (l.stopped != 0) 0 else l.weight;
        if (goods) {
            if (l.saving != 0) l.working *= 0.8;
            l.working *= 1 - l.strike;
        }
        weight += l.working;
    }
    const denominator = if (shared) weight else total;
    var made = s.made;
    var sales = s.sales;
    var profit = s.profit;
    if (s.accounts != 0) {
        const common = profit - sales + s.sold_cost + s.loss;
        var coop: ?*Lot = null;
        for (lots) |*l| {
            const part = if (denominator != 0) l.working / denominator else 0;
            l.made = made * part;
            if (l.owner == 0) {
                coop = l;
                continue;
            }
            l.sales = l.revenue;
            l.result = l.margin + common * part;
            sales -= l.sales;
            profit -= l.result;
        }
        const residual = coop orelse return false;
        residual.sales = sales;
        residual.result = profit;
    } else {
        var left = if (total == 0) 10 else denominator;
        for (lots) |*l| {
            const units = if (total == 0) l.units else l.working;
            const part = if (left != 0) units / left else 0;
            l.made = made * part;
            l.sales = sales * part;
            l.result = profit * part;
            made -= l.made;
            sales -= l.sales;
            profit -= l.result;
            left -= units;
        }
    }
    if (employers) {
        for (lots) |*l| {
            const part = if (total == 0) l.units / 10 else if (weight != 0) l.working / weight else 0;
            l.result += part * s.payroll - l.payroll;
        }
    }
    return true;
}

// track actions: 0 unchanged, 1 clear, 2 start a new sequence, 3 advance.
fn track(s: *Site, lots: []Lot, day: f64) void {
    const l = lots[0];
    const founder = l.owner == 0 and l.stopped == 0 and l.units > 2 and (lots.len == 1 or
        (s.item >= 0 and lots.len == 2 and l.employer != 0 and l.arrears == 0 and l.operating == 0 and l.result > 0 and l.made > 0));
    const previous = s.track != 0;
    s.track = 0;
    if (s.streak == 0 and !previous) return;
    if (s.streak == 0 or s.pledged != 0 or !founder) {
        s.track = 1;
        return;
    }
    if (previous and s.last == day) return;
    s.track = 3;
    if (!previous or s.last + 30 != day or s.units != l.units) {
        s.track = 2;
        s.months = 0;
        s.accumulated = 0;
    }
    if (s.months == 0) {
        s.known = 1;
        s.turnover = 0;
    }
    if (s.known != 0) s.turnover += l.sales;
    s.accumulated += l.result;
    s.months += 1;
    if (s.months == 12) {
        s.completed = 1;
        s.annual = s.turnover / 12;
        s.earnings = s.accumulated;
        s.months = 0;
        s.accumulated = 0;
    }
}

fn pledge(s: *Site, loans: []Loan) void {
    for (loans) |l| {
        if (l.balance <= 0) continue;
        s.pledged += l.balance;
        if (l.bridge != 0 and s.item >= 0) s.bridge += l.balance;
    }
}

pub fn close(data: []f64) bool {
    if (data.len == 0) return false;
    var rest: []f64 = data[1..];
    while (rest.len != 0) {
        const s = &(take(Site, &rest, 1) orelse return false)[0];
        const lots = take(Lot, &rest, s.lots) orelse return false;
        const loans = take(Loan, &rest, s.loans) orelse return false;
        // Goods observe entry before collateral is rebuilt. Services and
        // contracts observe the updated book, including new contract loans.
        if (s.kind != 1) pledge(s, loans);
        if (s.kind == 0) continue;
        if (lots.len == 0) return false;
        const traded = if (s.kind == 1) s.produced > 0 else s.sales > 0;
        s.streak = if (traded and s.operating != 0 and s.profit > 0) s.streak + 1 else 0;
        if (s.kind == 2) {
            s.book = s.capacity / 5;
            if (s.closed != 0) {
                for (lots) |*l| {
                    l.made = 0;
                    l.sales = 0;
                    l.result = 0;
                    l.employer = 0;
                }
            } else if (lots.len == 1) {
                lots[0].employer = 0;
                lots[0].made = s.made - s.remote_in + s.remote_out + s.clients;
                lots[0].sales = s.sales;
                lots[0].result = s.profit;
            }
        } else {
            if (s.kind == 1) {
                s.book = s.capital;
            } else if (s.kind == 3) {
                const book = if (s.capital != 0) s.capital else if (s.capacity != 0) s.capacity else @max(s.payroll, s.imports, 0.1 * s.sales);
                if (book > 0) s.book = book;
            } else return false;
            if (!allocate(s, lots)) return false;
        }
        track(s, lots, data[0]);
        if (s.kind == 1) pledge(s, loans);
    }
    return true;
}

test "production ownership and payroll cancel, loans follow entry tracking" {
    var data: [70]f64 = @splat(0);
    data[0] = 90;
    var rest: []f64 = data[1..];
    const s = &(take(Site, &rest, 1) orelse unreachable)[0];
    s.kind = 1;
    s.lots = 2;
    s.loans = 1;
    s.active = 1;
    s.sales = 100;
    s.profit = 40;
    s.made = 10;
    s.produced = 10;
    s.payroll = 20;
    s.operating = 1;
    const lots = take(Lot, &rest, 2) orelse unreachable;
    lots[0].weight = 7;
    lots[0].units = 7;
    lots[0].employer = 1;
    lots[0].payroll = 15;
    lots[1].weight = 3;
    lots[1].units = 3;
    lots[1].employer = 1;
    lots[1].payroll = 5;
    lots[1].owner = 1;
    rest[0..2].* = .{ 7, 1 };
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(27, lots[0].result);
    try std.testing.expectEqual(13, lots[1].result);
    try std.testing.expectEqual(2, s.track);
    try std.testing.expectEqual(7, s.bridge);
    try std.testing.expect(!close(data[0..69]));
}

test "service clears closed employers and retains partial legacy turnover" {
    var data: [52]f64 = @splat(0);
    data[0] = 120;
    var rest: []f64 = data[1..];
    const s = &(take(Site, &rest, 1) orelse unreachable)[0];
    s.kind = 2;
    s.lots = 1;
    s.operating = 1;
    s.profit = 3;
    s.sales = 30;
    s.made = 12;
    s.remote_in = 3;
    s.remote_out = 2;
    s.clients = 5;
    s.track = 1;
    s.last = 90;
    s.units = 10;
    s.months = 11;
    s.accumulated = 33;
    const l = &(take(Lot, &rest, 1) orelse unreachable)[0];
    l.units = 10;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(16, l.made);
    try std.testing.expectEqual(36, s.earnings);
    try std.testing.expectEqual(0, s.known);
    s.closed = 1;
    s.operating = 0;
    l.employer = 1;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(0, l.employer);
    try std.testing.expectEqual(0, l.result);
}
