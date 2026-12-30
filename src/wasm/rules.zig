// Shared numerical rules for live worlds and the independent replay.
const std = @import("std");
pub const Loan = extern struct { cash: f64, deposits: f64, loans: f64, funding: f64, idle: f64, amount: f64 };
pub fn lend(x: Loan) [3]f64 {
    return fund(x)[0..3].*;
}
pub fn fund(x: Loan) [4]f64 {
    const gap = @min(x.idle, @max(0, x.amount - @max(0, x.cash - 0.22 * x.deposits)));
    return .{ x.cash + gap - x.amount, x.loans + x.amount, x.funding + gap, gap };
}
pub const Draw = extern struct { rate: f64, balance: f64, term: f64, other_rate: f64, amount: f64, other_term: f64 };
pub fn draw(x: Draw) [4]f64 {
    const balance = x.balance + x.amount;
    return .{ balance, balance, (x.rate * x.balance + x.other_rate * x.amount) / balance, @max(x.term, x.other_term) };
}
pub const Firm = extern struct {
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
pub fn firm(x: Firm) [10]f64 {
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

pub const Home = extern struct { balance: f64, rate: f64, principal: f64, missed: f64, bank: f64, groups: [4][3]f64 };
pub fn home(l: Home) [12]f64 {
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

pub const Offer = extern struct {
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
pub fn contract(x: Offer) [4]f64 {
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
pub const Policy = extern struct {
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
pub fn duty(x: Policy) [1]f64 {
    const pressure = if (x.balance >= 0) 0 else if (x.gdp > 0) @min(1, -x.balance / (0.08 * x.gdp)) else 1;
    const need = @max(x.demand, x.imports);
    const spare = @max(0, x.capacity - @max(x.made, need - x.imports));
    const replace = if (x.imports > 0) @min(1, spare / x.imports) else 0;
    const shortage = if (need > 0) @max(0, 1 - x.capacity / need) else 0;
    const target = @min(x.dependency * (0.2 * pressure * replace - 0.85 * x.base * shortage), if (x.unmet > 0) -0.85 * x.base * x.unmet else std.math.inf(f64));
    const next = std.math.clamp(target, x.previous - 0.03, x.previous + 0.03);
    return .{@max(-x.base, @min(x.limit - x.base, next))};
}

pub const Frontier = extern struct {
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
pub fn frontier(x: Frontier) [2]f64 {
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

pub const Finance = extern struct { cash: f64, deposits: f64, idle: f64, equity: f64, loans: f64, stress: f64, late: f64, balance: f64, merchant: f64, imports: f64, sales: f64, outstanding: f64, crisis: f64, same_owner: f64, repaid: f64 };
pub fn credit(x: Finance) [1]f64 {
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

pub fn fleet(x: []const f64, out: []f64) ?usize {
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

// Price and fund an additional instalment from the same opening balance.
pub const Extension = extern struct { loan: Loan, rate: f64, balance: f64, term: f64, other_rate: f64, other_term: f64 };
pub fn extend(x: Extension) [8]f64 {
    const debt = draw(.{ .rate = x.rate, .balance = x.balance, .term = x.term, .other_rate = x.other_rate, .amount = x.loan.amount, .other_term = x.other_term });
    return fund(x.loan) ++ debt;
}
pub const Purchase = extern struct { terms: Finance, funding: f64, amount: f64, principal: f64, import_due: f64 };
pub fn reserve(x: Purchase) [8]f64 {
    const f = x.terms;
    if (x.amount <= 0 or x.amount > credit(f)[0]) return @splat(0);
    const cash = fund(.{ .cash = f.cash, .deposits = f.deposits, .loans = f.loans, .funding = x.funding, .idle = f.idle, .amount = x.amount });
    return cash ++ [4]f64{ 1, f.balance + x.amount, x.principal + x.amount, f.merchant + if (x.import_due != 0) 0 else x.amount };
}
test "a merchant reservation checks credit before drawing idle funds" {
    var x = std.mem.zeroes(Purchase);
    x.terms.cash = 22;
    x.terms.deposits = 100;
    x.terms.idle = 25;
    x.terms.equity = 100;
    x.amount = 26;
    try std.testing.expectEqual(@as(f64, 0), reserve(x)[4]);
    x.amount = 25;
    const result = reserve(x);
    try std.testing.expectEqual(@as(f64, 25), result[3]);
    try std.testing.expectEqual(@as(f64, 22), result[0]);
    try std.testing.expectEqual(@as(f64, 25), result[7]);
    x.terms.late = 1;
    try std.testing.expectEqual(@as(f64, 0), reserve(x)[4]);
}

pub const Lot = extern struct {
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
pub fn lot(x: Lot) [1]f64 {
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
