const std = @import("std");
const rules = @import("rules.zig");

pub const Header = extern struct {
    banks: f64,
    year: f64,
    minimum: f64,
    months: f64,
    unrestricted: f64,
};
pub const Bank = extern struct {
    cash: f64,
    deposits: f64,
    loans: f64,
    funding: f64,
    equity: f64,
    rate: f64,
    stress: f64,
    crisis: f64,
    pool: f64,
    trend: f64,
    has_pool: f64,
    drew: f64,

    fn idle(b: Bank) f64 {
        return if (b.has_pool != 0) @max(0, b.pool - 0.15 * b.trend) else 0;
    }
    pub fn room(b: Bank) f64 {
        const liquid = @max(0, @min(b.cash - 0.22 * b.deposits + b.idle(), b.equity * 7 - b.loans));
        return @min(liquid, 0.25 * b.equity) * (1 - b.stress);
    }
    fn advance(b: *Bank, amount: f64) void {
        const r = rules.fund(.{ .cash = b.cash, .deposits = b.deposits, .loans = b.loans, .funding = b.funding, .idle = b.idle(), .amount = amount });
        b.cash = r[0];
        b.loans = r[1];
        if (r[3] > 0) {
            b.pool -= r[3];
            b.funding = r[2];
            b.drew = 1;
        }
    }
};
pub const Input = extern struct { units: f64, price: f64, stock: f64, reserve: f64 };
pub const Request = extern struct {
    bank: f64,
    item: f64,
    waiting: f64,
    days: f64,
    afloat: f64,
    ordered: f64,
    bid: f64,
    deposit: f64,
    aboard: f64,
    transit: f64,
    stock: f64,
    owned: f64,
    inquiries: f64,
    supply: f64,
    price: f64,
    cost: f64,
    made: f64,
    turnover: f64,
    profit: f64,
    earnings: f64,
    losses: f64,
    delinquent: f64,
    bad: f64,
    split: f64,
    payroll: f64,
    arrears: f64,
    customer: f64,
    reserves: f64,
    advanced: f64,
    missed: f64,
    other_missed: f64,
    balance: f64,
    rate: f64,
    inputs: f64,
    updated: f64,
    paid: f64,
    shortage: f64,
    amount: f64,
    existing: f64,

    fn turnoverLimit(r: *const Request) f64 {
        if (!(r.turnover > 0) or r.bad != 0 or r.losses >= 9 or r.delinquent >= 3) return 0;
        const months: f64 = if (r.earnings > 0 and r.losses < 3) 3 else 1;
        return r.turnover * months / (1 + r.delinquent);
    }

    fn orderCover(r: *const Request, h: Header, rate: f64, stock: f64, inputs: []const Input, available: ?*f64) f64 {
        const price = @min(r.bid, r.price);
        const open = @max(0, r.ordered - stock);
        const deposit = @max(0, r.deposit - stock * r.price);
        const unpaid = @max(0, open * price - deposit);
        const base = 0.25 * unpaid;
        if (unpaid == 0 or r.item < 15 or !(price > r.cost * (1 + rate * r.days / h.year))) return base;
        var ready = open;
        var cost: f64 = 0;
        for (inputs) |i| {
            if (!(i.units > 0)) continue;
            ready = @min(ready, @max(0, i.stock - h.minimum * i.reserve) / i.units);
            cost += i.price * i.units;
        }
        if (!(price > cost)) return base;
        if (available) |q| q.* = ready;
        const eligible = @max(0, ready * price - deposit);
        return base + @max(0, @min(0.5 * eligible, ready * cost - deposit) - 0.25 * eligible);
    }

    fn emergency(r: *const Request, b: *const Bank, sea: f64) f64 {
        if (b.crisis == 0) return std.math.inf(f64);
        if (r.other_missed != 0 or r.bad != 0 or r.arrears != 0 or r.losses != 0 or !(r.profit > 0 and r.earnings > 0)) return 0;
        var confirmed = sea;
        if (r.ordered > 0) confirmed += 0.25 * @max(0, r.ordered * r.bid - r.deposit);
        return @min(confirmed, @min(r.turnover, 3 * r.earnings, b.equity * 0.25) * (1 - b.stress));
    }

    pub fn settle(r: *Request, h: Header, b: *Bank, inputs: []const Input, bill: ?f64, ready: ?*f64) void {
        r.updated = 0;
        r.paid = 0;
        r.shortage = 0;
        r.amount = 0;
        const share = if (r.aboard > 0) @min(1, r.transit / r.aboard) else 0;
        const turnover = r.turnoverLimit();
        if (bill == null and (if (r.waiting != 0) turnover == 0 else r.ordered == 0 and share == 0)) return;
        const sea = 0.7 * r.afloat * share;
        const stock = @max(0, @min(r.owned, r.stock, r.supply + h.months * r.inquiries));
        var cover = sea + 0.5 * @max(0, stock * r.price - r.deposit);
        if (r.ordered != 0) cover += r.orderCover(h, b.rate, stock, inputs, ready);
        const confirmed = r.ordered != 0 or (r.afloat > 0 and share != 0);
        const line = if ((stock > 0 or confirmed) and r.split == 0) turnover else 0;
        const limit = cover + line;
        if (!(limit > 0) and r.advanced == 0) return;
        r.updated = 1;
        var available = limit;
        if (!confirmed and line != 0 and h.unrestricted == 0) {
            const wage_months = r.arrears / @max(1e-9, r.payroll);
            available = cover + @min(line, r.turnover * 1.5) / (1 + wage_months);
        }
        if (r.existing != 0 and r.balance > limit) {
            r.paid = @min(r.balance - limit, @max(0, r.reserves - r.payroll - r.arrears - r.customer));
            r.reserves -= r.paid;
            r.balance -= r.paid;
            b.cash += r.paid;
            b.loans -= r.paid;
        }
        if (r.missed == 0) {
            var cost: f64 = 0;
            for (inputs) |i| cost += i.units * i.price;
            const materials = cost * @max(r.made, r.ordered);
            const need = (bill orelse (@max(1, @ceil(r.days / 30)) * (r.payroll + materials) + r.arrears)) - @max(0, r.reserves);
            const amount = @min(need, available - r.balance, r.emergency(b, sea) - r.balance, 0.25 * b.equity - r.balance, b.room());
            if (need > @max(0, amount) + 1e-9) r.shortage = 1;
            if (amount > 0) {
                r.amount = amount;
                b.advance(amount);
                r.rate = if (r.existing == 0) b.rate else (r.rate * r.balance + b.rate * amount) / (r.balance + amount);
                r.reserves += amount;
                r.balance += amount;
            }
        }
        r.advanced = if (r.balance > 1e-9) r.balance else 0;
    }
};

pub fn take(comptime T: type, data: *[]f64, count: f64) ?[]T {
    const size = @sizeOf(T) / 8;
    if (!(count >= 0 and count <= @as(f64, @floatFromInt(data.len / size)) and @floor(count) == count)) return null;
    const end = @as(usize, @intFromFloat(count)) * size;
    const rows: []T = @ptrCast(data.*[0..end]);
    data.* = data.*[end..];
    return rows;
}

pub fn fund(data: []f64) bool {
    if (data.len == 0) return true;
    var rows = data;
    const h = (take(Header, &rows, 1) orelse return false)[0];
    const banks = take(Bank, &rows, h.banks) orelse return false;
    while (rows.len > 0) {
        const r = &(take(Request, &rows, 1) orelse return false)[0];
        if (!(r.bank >= 0 and r.bank < h.banks and @floor(r.bank) == r.bank)) return false;
        const inputs = take(Input, &rows, r.inputs) orelse return false;
        const bank = &banks[@intFromFloat(r.bank)];
        // The preceding area quotes equipment before this draw or repayment.
        r.bank = bank.room();
        r.settle(h, bank, inputs, null, null);
    }
    return true;
}

test "a repaid invoice funds the next site before the pool is drawn" {
    try std.testing.expectEqual(39, @sizeOf(Request) / 8);
    var rows: [5 + 12 + 2 * 39]f64 = @splat(0);
    try std.testing.expect(fund(rows[0..0]));
    rows[0..5].* = .{ 1, 365.2425, 0.45, 3, 0 };
    rows[5..17].* = .{ 0, 0, 100, 0, 1000, 0.05, 0, 0, 20, 0, 1, 0 };
    const a: *Request = @ptrCast(&rows[17]);
    a.aboard = 1;
    a.transit = 1;
    a.afloat = 100;
    a.existing = 1;
    a.balance = 100;
    a.reserves = 100;
    const b: *Request = @ptrCast(&rows[56]);
    b.aboard = 1;
    b.transit = 1;
    b.afloat = 100;
    b.payroll = 60;
    try std.testing.expect(fund(&rows));
    try std.testing.expectEqual(20, a.bank);
    try std.testing.expectEqual(50, b.bank);
    try std.testing.expectEqual(30, a.paid);
    try std.testing.expectEqual(50, b.amount);
    try std.testing.expectEqual(1, b.shortage);
    try std.testing.expectEqual(120, rows[7]);
    try std.testing.expectEqual(20, rows[8]);
    try std.testing.expect(!fund(rows[0..55]));
}
