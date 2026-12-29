const std = @import("std");
const rules = @import("rules.zig");
fn flag(v: bool) f64 {
    return if (v) 1 else 0;
}
fn take(comptime T: type, rest: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(rest.len / width)) and @floor(n) == n)) return null;
    const len = @as(usize, @intFromFloat(n)) * width;
    const part: []T = @ptrCast(rest.*[0..len]);
    rest.* = rest.*[len..];
    return part;
}
const Draw = extern struct { due: f64, amount: f64 };
pub const Debt = extern struct { due: f64, balance: f64, loan: f64, matched: f64 };
const Port = extern struct {
    terms: rules.Finance,
    funding: f64,
    principal: f64,
    pool: f64,
    trend: f64,
    has_pool: f64,
    cash: f64,
    reserves: f64,
    payroll: f64,
    arrears: f64,
    day: f64,
    closed: f64,
    legacy: f64,
    blocked: f64,
    imports: f64,
    debts: f64,
    amount: f64,
    arrival: f64,
    mode: f64,
    start: f64,
    due: f64,
    own: f64,
    loan: f64,
    ok: f64,
    reservation: [8]f64,
    credit: f64,
    approved: f64,
    reopen: f64,
    ready: f64,
    draw: f64,
    balance: f64,
    fn assess(p: *Port, draws: []Draw, debts: []Debt) void {
        var t = &p.terms;
        if (p.blocked != 0) t.late = 1;
        t.idle = if (p.has_pool != 0) @max(0, p.pool - 0.15 * p.trend) else 0;
        t.outstanding = 0;
        for (draws) |d| t.outstanding += d.amount;
        p.credit = rules.credit(t.*)[0];
        const net = p.cash + @max(0, p.reserves - p.payroll - p.arrears);
        const repaid = if (t.same_owner != 0) t.repaid else 0;
        p.approved = if (net < 0 and -net > @max(p.credit * 0.01, repaid, t.sales)) 0 else @max(0, net + p.credit);
        var cleared = p.legacy == 0;
        for (debts) |d| if (d.due <= p.day and d.balance > 0) {
            cleared = false;
            break;
        };
        p.reopen = if (cleared) @max(0, p.cash) + p.credit else 0;
        p.ready = flag(cleared and p.closed == 0);
    }
    pub fn commit(p: *Port, draws: []Draw) void {
        p.ok = 0;
        p.draw = -1;
        p.own = 0;
        p.loan = 0;
        if (p.mode == 0) {
            if (p.ready == 0 or !std.math.isFinite(p.amount) or p.amount < 0) return;
            if (p.amount <= p.cash) {
                p.ok = 1;
                return;
            }
            p.own = @min(@max(0, p.reserves - p.payroll - p.arrears), p.amount - p.cash);
            p.loan = p.amount - p.cash - p.own;
            if (p.cash + p.own < 0 and p.approved == 0 and p.loan > 0) {
                const net = p.cash + p.own;
                if (-net > @max(p.credit * 0.01, if (p.terms.same_owner != 0) p.terms.repaid else 0, p.terms.sales)) return;
            }
            p.due = p.start + 90 * (1 + @ceil((@max(p.day, p.arrival) - p.start) / 90));
        } else {
            p.loan = p.amount;
            p.due = p.arrival;
        }
        if (p.loan > 0) {
            p.reservation = rules.reserve(.{ .terms = p.terms, .funding = p.funding, .amount = p.loan, .principal = p.principal, .import_due = flag(p.mode != 1) });
            if (p.reservation[4] == 0) return;
            p.pool -= p.reservation[3];
            if (p.mode != 1) {
                p.balance = p.loan;
                for (draws, 0..) |d, i| if (d.due == p.due) {
                    p.draw = @floatFromInt(i);
                    p.balance += d.amount;
                    break;
                };
            }
        }
        p.reserves -= p.own;
        if (p.mode == 0) p.cash = p.amount;
        p.ok = 1;
    }
};
pub const Book = struct {
    p: *Port,
    draws: []Draw,
    debts: []Debt,
    // Each linked quote reserves one extra maturity. When the predicted
    // book outgrows it, retain the independent opening and let the normal
    // live-book check request a fresh quote.
    pub fn linked(rest: *[]f64, before: []f64, cash: f64) ?Book {
        var prior = before;
        const old = view(&prior) orelse return null;
        const input = rest.*;
        var current = view(rest) orelse return null;
        if (current.debts.len != 0 or rest.len < 4) return null;
        rest.* = rest.*[4..];
        const capacity = current.draws.len + 1;
        const p = current.p;
        const q = old.p;
        const borrowed = q.ok != 0 and q.loan > 0;
        const n = old.draws.len + @as(usize, @intFromBool(borrowed and q.draw < 0));
        if (n <= capacity) {
            const draws: []Draw = @ptrCast(input[@sizeOf(Port) / 8 ..][0 .. 2 * n]);
            @memcpy(draws[0..old.draws.len], old.draws);
            p.terms.balance = if (borrowed) q.reservation[5] else q.terms.balance;
            p.terms.merchant = if (borrowed) q.reservation[7] else q.terms.merchant;
            p.principal = if (borrowed) q.reservation[6] else q.principal;
            p.reserves = q.reserves;
            p.cash = cash;
            if (borrowed) {
                if (q.draw >= 0) {
                    if (!(q.draw < @as(f64, @floatFromInt(old.draws.len)))) return null;
                    draws[@intFromFloat(q.draw)].amount = q.balance;
                } else {
                    var i = n - 1;
                    while (i > 0 and draws[i - 1].due > q.due) : (i -= 1) draws[i] = draws[i - 1];
                    draws[i] = .{ .amount = q.balance, .due = q.due };
                }
            }
            current.draws = draws;
            p.imports = @floatFromInt(n);
        }
        // The opening balances are required even if commit spends them.
        input[@sizeOf(Port) / 8 + 2 * capacity ..][0..2].* = .{ p.cash, p.reserves };
        p.assess(current.draws, current.debts);
        return current;
    }
    pub fn parse(rest: *[]f64) ?Book {
        const b = view(rest) orelse return null;
        b.p.assess(b.draws, b.debts);
        return b;
    }
    // A surface auction first prices the entire list, and only then
    // reserves accepted invoices using those exact opening amounts.
    pub fn view(rest: *[]f64) ?Book {
        const p = &(take(Port, rest, 1) orelse return null)[0];
        const draws = take(Draw, rest, p.imports) orelse return null;
        const debts = take(Debt, rest, p.debts) orelse return null;
        return .{ .p = p, .draws = draws, .debts = debts };
    }
};
pub fn quote(data: []f64) bool {
    var rest = data;
    _ = Book.parse(&rest) orelse return false;
    return rest.len == 0;
}
pub fn purchase(data: []f64) bool {
    var rest = data;
    const b = Book.parse(&rest) orelse return false;
    if (rest.len != 0) return false;
    b.p.commit(b.draws);
    return true;
}

const Treasury = extern struct {
    reserves: f64,
    spending: f64,
    revenue: f64,
    committed: f64,
    stress: f64,
    bills: f64,
    fn room(t: Treasury) f64 {
        if (t.stress != 0 or !(t.reserves > t.spending / 4)) return 0;
        return @max(0, @min(t.reserves - t.spending / 4, t.revenue / 1200 - t.committed));
    }
};
pub const Offer = extern struct {
    seller: Treasury,
    buyer: Treasury,
    same: f64,
    trust: f64,
    item: f64,
    population: f64,
    food: f64,
    used: f64,
    seller_cash: f64,
    reserves: f64,
    payroll: f64,
    arrears: f64,
    closed: f64,
    price: f64,
    minimum: f64,
    sales: f64,
    cash: f64,
    buyer_arrears: f64,
    ready: f64,
    kind: f64,
    limit: f64,
    pub fn assess(o: *Offer, debts: []const Debt) void {
        o.kind = 0;
        o.limit = 0;
        if (o.same != 0 or o.cash < 0 or o.ready == 0) return;
        var outstanding: f64 = 0;
        var borrowed = false;
        for (debts) |d| {
            outstanding += d.balance;
            if (d.loan != 0) borrowed = true;
        }
        if (o.item == 3 and o.population > 0 and o.food < o.used) {
            const own = o.buyer.room();
            if (own > 0) {
                o.kind = 2;
                o.limit = own;
                return;
            }
            const help = o.seller.room();
            if (o.trust >= 20 and help > 0) {
                if (o.trust >= 50 and o.food < 0.25 * o.used) {
                    o.kind = 3;
                    o.limit = help;
                    return;
                }
                if (!borrowed) {
                    o.kind = 4;
                    o.limit = help;
                    return;
                }
            }
        }
        if (o.closed != 0 or o.arrears != 0 or o.trust < 0 or o.seller_cash < 0 or o.buyer_arrears > 0 or o.price < o.minimum) return;
        const limit = @min(@max(0, o.reserves - o.payroll - o.arrears) * 0.2, o.sales * 0.25 - outstanding);
        if (limit > 0) {
            o.kind = 1;
            o.limit = limit;
        }
    }
};
pub fn external(data: []f64) bool {
    var rest = data;
    const o = &(take(Offer, &rest, 1) orelse return false)[0];
    if (rest.len % 4 != 0) return false;
    o.assess(@ptrCast(rest));
    return true;
}
const Delivery = extern struct {
    bill: f64,
    total: f64,
    due: f64,
    balance: f64,
    entry: f64,
};
pub fn deliver(data: []f64) bool {
    var rest = data;
    const b = Book.parse(&rest) orelse return false;
    const p = b.p;
    const o = &(take(Offer, &rest, 1) orelse return false)[0];
    const d = &(take(Delivery, &rest, 1) orelse return false)[0];
    if (rest.len != 0 or !(o.kind >= 1 and o.kind <= 4)) return false;
    const amount = d.bill - p.amount;
    const payer = if (o.kind == 2) &o.buyer else &o.seller;
    const funds = if (o.kind == 1) @max(0, o.reserves - o.payroll - o.arrears) else payer.room();
    const tolerance = std.math.floatEps(f64) * d.bill * 2;
    p.ok = 0;
    if (!(amount > 0) or amount > o.limit + tolerance or amount > funds + tolerance) return true;
    p.commit(b.draws);
    if (p.ok == 0) return true;
    d.total += amount;
    if (o.kind == 1) o.reserves -= amount else {
        payer.reserves -= amount;
        payer.committed += amount;
        if (o.kind != 4) payer.bills += amount;
    }
    d.entry = -1;
    if (o.kind == 1 or o.kind == 4) {
        d.due = p.day + @as(f64, if (o.kind == 1) 90 else 180);
        d.balance = amount;
        for (b.debts, 0..) |debt, i| if (debt.matched != 0 and debt.due == d.due) {
            d.entry = @floatFromInt(i);
            d.balance += debt.balance;
            break;
        };
    }
    p.cash += amount;
    return true;
}

const Receipt = extern struct {
    cash: f64,
    bank: f64,
    loans: f64,
    merchant: f64,
    balance: f64,
    missed: f64,
    repaid: f64,
    principal: f64,
    interest: f64,
    receipt: f64,
    day: f64,
    year: f64,
    imports: f64,
    draws: f64,
    record: f64,
    drop: f64,
    posted: f64,
};
const Lot = extern struct { principal: f64, rate: f64, day: f64 };
pub fn collect(data: []f64) bool {
    var rest = data;
    const r = &(take(Receipt, &rest, 1) orelse return false)[0];
    const imports = take(f64, &rest, r.imports) orelse return false;
    const draws = take(Lot, &rest, r.draws) orelse return false;
    if (rest.len != 0) return false;
    for (draws) |d| {
        r.principal += d.principal;
        r.interest += d.principal * d.rate * (r.day - d.day) / r.year;
    }
    if (draws.len != 0 and r.principal == 0) return true;
    r.posted = 1;
    r.merchant = @max(0, r.merchant - r.principal);
    const available = @max(0, r.receipt, r.cash);
    const paid = @min(available, @max(0, r.balance - r.merchant));
    const fee = @min(r.interest, available - paid);
    r.cash = r.cash - paid - fee;
    r.bank += paid + fee;
    r.loans -= paid;
    r.balance -= paid;
    var retained: f64 = 0;
    if (r.balance != 0) {
        var total: f64 = 0;
        for (imports) |amount| total += amount;
        var excess = if (paid > 0) r.merchant + total - r.balance else 0;
        for (imports) |*amount| {
            if (excess > 0) {
                const used = @min(excess, amount.*);
                amount.* -= used;
                excess -= used;
                if (amount.* == 0) r.drop += 1;
            }
            retained += amount.*;
        }
    }
    if (paid > 0 and r.missed == 0 and r.balance - r.merchant <= 1e-8) {
        r.repaid += paid;
        r.record = 1;
    }
    if (r.balance - r.merchant - retained <= 1e-8) r.missed = 0;
    return true;
}
test "reserve a single loan after payroll and aggregate draws at the same maturity" {
    try std.testing.expectEqual(52 * 8, @sizeOf(Port));
    try std.testing.expectEqual(31 * 8, @sizeOf(Offer));
    var d: [54]f64 = @splat(0);
    const p: *Port = @ptrCast(&d);
    p.terms.equity = 1000;
    p.terms.cash = 300;
    p.cash = 7;
    p.reserves = 12;
    p.payroll = 2;
    p.imports = 1;
    p.amount = 37;
    p.arrival = 30;
    p.day = 1;
    d[52] = 180;
    d[53] = 5;
    try std.testing.expect(purchase(&d));
    try std.testing.expectEqual(1, p.ok);
    try std.testing.expectEqual(20, p.loan);
    try std.testing.expectEqual(25, p.balance);
    try std.testing.expectEqual(280, p.reservation[0]);
    try std.testing.expect(!purchase(d[0..53]));
}

// A shipment may reserve the same bank twice. Price the buyer first, then
// let the seller commit (or reject) the second leg against that reservation.
const Shipment = extern struct {
    quantity: f64,
    price: f64,
    duty: f64,
    prior: f64,
    prepaid: f64,
    mode: f64,
    fixed: f64,
    seller: f64,
    buyer: f64,
    deposit: f64,
    loading: f64,
    acceptance: f64,
    ordered: f64,
    transit: f64,
    delivered: f64,
    impaired: f64,
    losses: f64,
    earnings: f64,
    bank: f64,
    treasury: f64,
    gdp: f64,
    profit: f64,
    stored: f64,
    available: f64,
    ore_price: f64,
    from_cash: f64,
    paid: f64,
    change: f64,
    value: f64,
    stocked: f64,
    fresh: f64,
    borrowed: f64,
    cash: f64,
    applied: f64,
    escrow: f64,
    closing: f64,
    fn terms(s: *Shipment, p: *Port) void {
        if (s.fixed != 0) return;
        const completed = s.ordered - s.transit;
        const filled = if (completed > 0) s.delivered / completed else 0;
        s.seller = if (s.impaired != 0 or s.losses >= 9 or (completed > 0 and filled < 0.8)) -1 else if (filled >= 0.95 and s.earnings > 0) 1 else 0;
        const debt = @max(0, -p.cash);
        const limit = @max(0, s.treasury * 0.12 + @max(0, s.gdp) * 0.04 + @max(0, s.profit) * 0.02);
        s.buyer = if (p.terms.crisis != 0 or debt > 0.5 * limit) -1 else if (s.bank != 0 and p.terms.stress < 0.22 and limit > 0 and debt < 0.1 * limit and s.delivered > 0) 1 else 0;
        s.deposit = 30 + 10 * s.seller - 5 * s.buyer;
        s.acceptance = 30 + 10 * s.buyer - 5 * s.seller;
        s.loading = 100 - s.deposit - s.acceptance;
    }
};
pub fn shipment(data: []f64) bool {
    var rest = data;
    const b = Book.parse(&rest) orelse return false;
    const s = &(take(Shipment, &rest, 1) orelse return false)[0];
    if (rest.len != 0) return false;
    const p = b.p;
    const cash = p.cash;
    const bill = s.quantity * s.price * (1 + s.duty);
    p.amount = @max(0, bill - s.prior);
    if (!std.math.isFinite(bill)) {
        p.ok = 0;
        return true;
    }
    // 0 no loading payment, 1 ordinary, 2 segregated, 3 ore, 4 ore without advance.
    if (s.mode > 0 and s.mode < 4) {
        s.terms(p);
        s.paid = (s.deposit + s.loading) / 100 * s.quantity * s.price;
        s.change = s.paid - s.prior;
    }
    p.commit(b.draws);
    if (p.ok == 0) return true;
    var after = cash;
    if (s.mode == 1) after -= s.change else if (s.mode == 2) after = after + s.prior - s.paid else if (s.mode >= 3) {
        s.stocked = @min(s.quantity, s.stored);
        s.fresh = @min(s.quantity - s.stocked, s.available);
        s.value = s.fresh * s.ore_price;
        s.cash = @min(@max(0, s.from_cash), @max(0, s.value - s.paid));
        s.borrowed = @max(0, s.value - s.paid - s.cash);
        if (s.prior > s.value) after -= s.value - s.prior;
        s.applied = @min(s.prior, s.value);
        after = after - s.paid + s.applied;
    }
    var funded = if (p.amount <= cash) after else p.amount + (after - cash);
    if (s.mode == 0) funded += s.prior;
    s.escrow = bill - (if (s.mode == 0) s.prepaid else s.paid);
    s.closing = funded - s.escrow;
    return true;
}
test "load net of the prior deposit, holding only the unpaid fraction" {
    var d: [52 + 36]f64 = @splat(0);
    const p: *Port = @ptrCast(&d);
    p.terms.cash = 300;
    p.terms.equity = 1000;
    p.cash = 10;
    const s: *Shipment = @ptrCast(&d[52]);
    s.quantity = 10;
    s.price = 10;
    s.mode = 1;
    s.prior = 30;
    try std.testing.expect(shipment(&d));
    try std.testing.expectEqual(60, p.loan);
    try std.testing.expectEqual(70, s.paid);
    try std.testing.expectEqual(30, s.escrow);
    try std.testing.expectEqual(0, s.closing);
}

test "linked buyer carries principal, inserts a due date, and adds the next draw at that date" {
    var before = @as([54]f64, @splat(0));
    before[0] = 100;
    before[3] = 1000;
    before[24] = 90;
    before[28] = 1;
    before[30] = 10;
    before[52] = 270;
    before[53] = 2;
    var rest: []f64 = &before;
    const first = Book.parse(&rest) orelse return error.Invalid;
    first.p.commit(first.draws);
    var after = @as([58]f64, @splat(0));
    after[0] = 90;
    after[3] = 1000;
    after[24] = 90;
    after[28] = 1;
    after[30] = 4;
    rest = &after;
    const second = Book.linked(&rest, &before, 0) orelse return error.Invalid;
    try std.testing.expectEqual(10, second.p.terms.balance);
    try std.testing.expectEqual(10, second.p.principal);
    try std.testing.expectEqual(2, second.draws.len);
    try std.testing.expectEqual(180, second.draws[0].due);
    try std.testing.expectEqual(270, second.draws[1].due);
    second.p.commit(second.draws);
    var third = @as([58]f64, @splat(0));
    third[28] = 1;
    rest = &third;
    const again = Book.linked(&rest, &after, 3) orelse return error.Invalid;
    try std.testing.expectEqual(14, again.draws[0].amount);
    try std.testing.expectEqual(3, third[56]);
    try std.testing.expectEqual(0, rest.len);
    // Another due date would exceed the reserved forecast. Keep the
    // independent opening for live verification, without dropping a draw.
    second.p.draw = -1;
    second.p.due = 360;
    var fallback = @as([58]f64, @splat(0));
    fallback[20] = 8;
    fallback[28] = 1;
    fallback[52] = 270;
    fallback[53] = 2;
    rest = &fallback;
    const independent = Book.linked(&rest, &after, 0) orelse return error.Invalid;
    try std.testing.expectEqual(8, independent.p.cash);
    try std.testing.expectEqual(1, independent.draws.len);
    try std.testing.expectEqual(2, independent.draws[0].amount);
    rest = third[0..53];
    try std.testing.expect(Book.linked(&rest, &after, 0) == null);
}

// Ground quotes are speculative. Read live balances once into the local
// proposal; only the validated settlement may update resident accounts.
fn amountOrZero(x: f64) f64 {
    return if (std.math.isNan(x)) 0 else x;
}
pub fn loadOpening(p: []f64) bool {
    const account = @import("state.zig").account;
    const width = @sizeOf(Port) / 8;
    if (p.len < width or (p.len - width) % 2 != 0) return false;
    if (p[34] != 0) {
        const bank = account(p[34]) orelse return false;
        p[0] = amountOrZero(bank[0]);
        p[1] = amountOrZero(bank[1]);
        p[2] = 0;
        p[3] = amountOrZero(bank[2]);
        p[4] = amountOrZero(bank[3]);
        p[5] = amountOrZero(bank[4]);
        p[15] = amountOrZero(bank[5]);
    }
    if (p[35] != 0) {
        const buyer = account(p[35]) orelse return false;
        p[20] = amountOrZero(buyer[0]);
    }
    if (p[36] != 0) {
        const loan = account(p[36]) orelse return false;
        p[6] = flag(p[6] != 0 or amountOrZero(loan[3]) != 0);
        p[7] = amountOrZero(loan[0]);
        p[16] = amountOrZero(loan[1]);
        p[8] = amountOrZero(loan[2]);
    }
    if (p[37] != 0) {
        const firm = account(p[37]) orelse return false;
        for (0..3) |i| p[21 + i] = amountOrZero(firm[i]);
    }
    var at: usize = width;
    while (at < p.len) : (at += 2) {
        if (!std.math.isNan(p[at + 1]) or !(p[at] < 0)) continue;
        const draw = account(-p[at]) orelse return false;
        p[at] = draw[0];
        p[at + 1] = draw[1];
    }
    return true;
}
test "reject dangling resident references instead of silently drawing on stale terms" {
    var p: [54]f64 = @splat(0);
    try std.testing.expect(loadOpening(&p));
    for (34..38) |i| {
        p[i] = 1;
        try std.testing.expect(!loadOpening(&p));
        p[i] = 0;
    }
    p[52] = -1;
    p[53] = std.math.nan(f64);
    try std.testing.expect(!loadOpening(&p));
}
