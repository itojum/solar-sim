const std = @import("std");
const biz = @import("business.zig");
const wages = @import("servicePay.zig");
const plots = @import("plots.zig");

// A firm either has its own payroll or pools independent workplace books.
// Site records are contiguous even when their lots are not.
const Account = extern struct {
    payroll: f64,
    first: f64,
    count: f64,
    weight: f64,
    profit: f64,
    revenue: f64,
    capacity: f64,
    cost: f64,
    active: f64,
    made: f64,
    accounts: f64,
    sold_cost: f64,
    owner_loss: f64,
    cash: biz.Cash,
    fn clear(a: *Account) void {
        const c = &a.cash;
        c.earnings = (if (std.math.isNan(c.earnings)) a.profit else c.earnings) * 0.85 + a.profit * 0.15;
        c.turnover = (if (std.math.isNan(c.turnover)) a.revenue else c.turnover) * 0.85 + a.revenue * 0.15;
        c.reserves = 0;
        c.arrears = 0;
        c.delinquent = 0;
        c.disbursed = 0;
        c.update = 1;
    }
    fn include(a: *Account, c: *const biz.Cash) void {
        a.cash.reserves += c.reserves;
        a.cash.arrears += c.arrears;
        a.cash.delinquent = @max(a.cash.delinquent, c.delinquent);
        a.cash.disbursed += c.disbursed;
    }
};
const Firm = extern struct {
    book: Account,
    branches: f64,
    kind: f64,
    losses: f64,
    rate: f64,
    paused: f64,
    overhead: f64,
    opportunity: f64,
    protected: f64,
    wanted: f64,
    infrastructure: f64,
    grant: f64,
    minimum: f64,
    requirement: f64,
    price: f64,
    unit_cost: f64,
    target: f64,
    stock: f64,
    reason: f64,
    fn schedule(f: *Firm) void {
        if (f.kind == 0) return;
        const a = &f.book;
        const net = if (f.kind == 2) a.profit + a.cash.subsidy else a.profit;
        f.losses = if (net < 0) f.losses + 1 else 0;
        if (f.kind == 2) {
            if (f.grant != 0 and a.cash.arrears == 0) {
                f.rate = if (f.grant == 2 and f.requirement > 0) 1 else if (f.grant == 3) @max(f.rate, 0.2) else @min(1, @max(f.rate + 0.15, f.minimum));
                f.reason = 1;
            } else if (f.infrastructure != 0) {
                f.rate = 1;
                f.reason = 2;
            } else if (f.rate == 0) {
                if ((f.opportunity > 0 or (f.target > f.stock and f.price > f.unit_cost * 1.1)) and a.cash.arrears == 0) {
                    f.rate = 0.35;
                    f.reason = 3;
                }
            } else if (net >= 0) {
                f.rate = @min(1, f.rate + 0.15);
                f.reason = 4;
            } else if (f.losses >= 3) {
                f.rate = if (f.losses >= 9 and a.cash.reserves <= 0) 0 else @max(0.2, f.rate - 0.15);
                f.reason = if (f.rate != 0) 5 else 6;
            } else f.reason = 7;
            return;
        }
        if (f.protected != 0) {
            f.rate = @min(1, f.rate + 0.35);
            f.reason = 8;
        } else if (f.paused != 0) {
            if (f.opportunity != 0 and (f.losses < 24 or a.cash.reserves > 0)) {
                f.rate = 0.35;
                f.reason = 9;
            } else if (a.cash.reserves <= 0 and f.losses >= 24) f.reason = 10;
        } else if (net >= 0) {
            f.rate = @min(1, f.rate + 0.15);
            f.reason = if (f.rate == 1) 4 else 11;
        } else if (f.wanted != 0) {
            f.rate = @min(1, f.rate + 0.15);
            f.reason = 12;
        } else if (f.losses >= 3) {
            f.rate = @max(0.2, f.rate - 0.15);
            if (f.losses >= 9 and a.cash.reserves <= f.overhead * 6) f.rate = 0;
            f.reason = if (f.rate != 0) 5 else 6;
        } else f.reason = 7;
    }
};
// Ordinary monthly factories use the same continuation and insolvency
// policy. Payroll and the available working cash are already settled.
pub fn factorySchedule(f: anytype, overhead: f64) void {
    var row = std.mem.zeroes(Firm);
    row.kind = 1;
    row.book.profit = f.profit;
    row.book.cash.reserves = f.cash.reserves;
    row.losses = f.prior_losses;
    row.rate = f.prior_rate;
    row.paused = f.paused;
    row.overhead = overhead;
    row.opportunity = f.opportunity;
    row.protected = f.critical;
    row.wanted = f.wanted;
    row.schedule();
    f.losses = row.losses;
    f.rate = row.rate;
    f.reason = row.reason;
}

const Employer = extern struct {
    units: f64,
    weight: f64,
    stopped: f64,
    coop: f64,
    saving: f64,
    strike: f64,
    exists: f64,
    premium: f64,
    sales: f64,
    margin: f64,
    stock: f64,
    losses: f64,
    made: f64,
    result: f64,
    capacity: f64,
    cost: f64,
    cash: biz.Cash,
};

fn index(n: f64, limit: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(limit)) and @floor(n) == n)) return null;
    return @intFromFloat(n);
}
fn take(comptime T: type, data: *[]f64, amount: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    const n = index(amount, data.len / width) orelse return null;
    const items: []T = @ptrCast(data.*[0 .. n * width]);
    data.* = data.*[n * width ..];
    return items;
}

// Reuse the pre-financing employment book and the workshop's physical
// allocation rule. A stopped employer still owes its full retained payroll.
fn payLots(a: *Account, payroll: *biz.Payroll, rows: []Employer) bool {
    if (rows.len > 10 or rows.len < 2) return false;
    var book = std.mem.zeroes(wages.Site);
    book.mode = 1;
    var shop = std.mem.zeroes(wages.Shop);
    shop.workers = a.cash.workers;
    shop.payroll = a.cash.payroll;
    shop.reserves = a.cash.reserves;
    shop.arrears = a.cash.arrears;
    shop.delinquent = a.cash.delinquent;
    var workers: [10]wages.Lot = undefined;
    const jobs = workers[0..rows.len];
    for (rows, jobs) |*e, *l| {
        l.* = std.mem.zeroes(wages.Lot);
        l.exists = e.exists;
        l.coop = e.coop;
        l.stopped = e.stopped;
        l.units = e.units;
        l.weight = e.weight;
        l.premium = e.premium;
        l.reserves = e.cash.reserves;
        l.advanced = e.cash.advanced;
        l.workers = e.cash.workers;
        l.arrears = e.cash.arrears;
        l.delinquent = e.cash.delinquent;
    }
    wages.sync(&shop, jobs);
    wages.assign(&book, &shop, jobs);
    _ = wages.distribute(&shop, jobs, false);
    var site = std.mem.zeroes(plots.Site);
    site.active = a.active;
    site.made = a.made;
    site.sales = a.revenue;
    site.profit = a.profit;
    site.accounts = a.accounts;
    site.loss = a.owner_loss;
    site.sold_cost = a.sold_cost;
    site.payroll = a.cash.payroll;
    var output: [10]plots.Lot = undefined;
    const lots = output[0..rows.len];
    var stock = a.cash.stock_change;
    for (rows, jobs, lots) |*e, *l, *o| {
        o.* = std.mem.zeroes(plots.Lot);
        o.owner = 1 - e.coop;
        o.units = e.units;
        o.weight = e.weight;
        o.stopped = e.stopped;
        o.saving = e.saving;
        o.strike = e.strike;
        o.employer = 1;
        o.payroll = l.payroll;
        o.revenue = e.sales;
        o.margin = e.margin;
        if (a.accounts != 0 and e.coop == 0) stock -= e.stock;
    }
    if (!plots.allocate(&site, lots)) return false;
    var weight: f64 = 0;
    for (lots) |*o| weight += o.working;
    a.clear();
    const locked = a.cash.plan + a.cash.customer_funds + a.cash.merchant_due + @max(a.cash.advanced, a.cash.float);
    for (rows, jobs, lots) |*e, *l, *o| {
        const rights = e.units / 10;
        const share = if (a.active == 0) rights else if (weight != 0) o.working / weight else 0;
        e.made = o.made;
        e.sales = o.sales;
        e.result = o.result;
        e.cost = e.sales - e.result;
        e.losses = if (e.result < 0) e.losses + 1 else 0;
        e.capacity = a.capacity * rights;
        const c = &e.cash;
        c.payroll = l.payroll;
        c.workers = l.workers;
        c.reserves = l.reserves;
        c.arrears = l.arrears;
        c.delinquent = l.delinquent;
        c.disbursed = c.payroll;
        c.stock_change = if (a.accounts == 0) stock * share else if (e.coop != 0) stock else e.stock;
        c.subsidy = a.cash.subsidy * share;
        c.collected = a.cash.collected * (if (a.revenue != 0) e.sales / a.revenue else share);
        c.plan = locked * rights;
        biz.settleCash(c, payroll, e.result, e.sales, e.capacity);
        a.include(c);
    }
    return true;
}
fn settleSite(a: *Account, payrolls: []biz.Payroll, lots: []Employer) bool {
    const i = index(a.payroll, payrolls.len) orelse return false;
    if (i == payrolls.len) return false;
    if (a.count == 0) {
        biz.settleCash(&a.cash, &payrolls[i], a.profit, a.revenue, a.capacity);
        return true;
    }
    const k = index(a.first, lots.len) orelse return false;
    const n = index(a.count, lots.len - k) orelse return false;
    return payLots(a, &payrolls[i], lots[k..][0..n]);
}
fn settleBranches(a: *Account, branches: []Account, payrolls: []biz.Payroll, lots: []Employer) bool {
    var cash: f64 = 0;
    for (branches) |*b| cash += b.cash.reserves;
    const total = a.cash.reserves;
    a.clear();
    for (branches) |*b| {
        if (cash > total) b.cash.reserves *= total / cash else if (cash < total) b.cash.reserves += (total - cash) * b.weight;
        const share = if (a.revenue != 0) b.revenue / a.revenue else b.weight;
        b.cost = (a.revenue - a.profit - a.cash.payroll) * share + b.cash.payroll;
        b.profit = b.revenue - b.cost;
        b.capacity = a.capacity * b.weight;
        b.cash.subsidy = a.cash.subsidy * b.weight;
        b.cash.collected = a.cash.collected * share;
        b.cash.plan = a.cash.plan * b.weight;
        if (!settleSite(b, payrolls, lots)) return false;
        a.include(&b.cash);
    }
    return true;
}
pub fn settle(data: []f64) bool {
    if (data.len < 4) return false;
    var rest = data[4..];
    const payrolls = take(biz.Payroll, &rest, data[0]) orelse return false;
    const firms = take(Firm, &rest, data[1]) orelse return false;
    var branches = take(Account, &rest, data[2]) orelse return false;
    const lots = take(Employer, &rest, data[3]) orelse return false;
    if (rest.len != 0) return false;
    for (firms) |*f| {
        const n = index(f.branches, branches.len) orelse return false;
        if (n == 0) {
            if (!settleSite(&f.book, payrolls, lots)) return false;
        } else if (!settleBranches(&f.book, branches[0..n], payrolls, lots)) return false;
        branches = branches[n..];
        f.schedule();
    }
    return branches.len == 0;
}
test "split production pays the operating line while the stopped firm misses payroll" {
    try std.testing.expectEqual(35 * 8, @sizeOf(Account));
    try std.testing.expectEqual(53 * 8, @sizeOf(Firm));
    try std.testing.expectEqual(38 * 8, @sizeOf(Employer));
    var data: [4 + 4 + 53 + 76]f64 = @splat(0);
    data[0..4].* = .{ 1, 1, 0, 2 };
    data[4..8].* = .{ 100, 20, 100, 100 };
    const a: *Account = @ptrCast(&data[8]);
    a.count = 2;
    a.active = 0.7;
    a.capacity = 1000;
    a.revenue = 100;
    a.cash.payroll = 100;
    a.cash.workers = 100;
    const lots: []Employer = @ptrCast(data[61..]);
    lots[0].units = 7;
    lots[0].weight = 7;
    lots[0].coop = 1;
    lots[1].units = 3;
    lots[1].weight = 3;
    lots[1].stopped = 1;
    lots[0].cash.workers = 70;
    lots[1].cash.workers = 30;
    lots[0].exists = 1;
    lots[1].exists = 1;
    for (lots) |*l| {
        l.cash.income_rate = 0.2;
        l.cash.tax = 0.2;
    }
    try std.testing.expect(settle(&data));
    try std.testing.expectEqual(70, a.cash.disbursed);
    try std.testing.expectEqual(30, a.cash.arrears);
    try std.testing.expectEqual(24, a.cash.reserves);
    try std.testing.expectEqual(14, data[5]);
    try std.testing.expect(!settle(data[0 .. data.len - 1]));
}
