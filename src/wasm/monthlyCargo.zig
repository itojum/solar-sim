const std = @import("std");
const accounts = @import("factoryAccounts.zig");
const funds = @import("cargoFunds.zig");
const policy = @import("industrialPolicy.zig");

// Only actual exporters and outstanding advances need a row. Inventory,
// payroll and opening cash are already in the branch's sales account.
const Row = extern struct {
    start: f64,
    length: f64,
    firm: f64,
    review: f64,
    branch: f64,
    bank: f64,
    item: f64,
    days: f64,
    afloat: f64,
    ordered: f64,
    bid: f64,
    deposit: f64,
    aboard: f64,
    transit: f64,
    inquiries: f64,
    supply: f64,
    turnover: f64,
    profit: f64,
    earnings: f64,
    losses: f64,
    delinquent: f64,
    bad: f64,
    split: f64,
    arrears: f64,
    customer: f64,
    advanced: f64,
    missed: f64,
    other_missed: f64,
    balance: f64,
    blocked: f64,
    status: f64,
    price: f64,
    materials: f64,
    reserves: f64,
    paid: f64,
    amount: f64,
    shortage: f64,
    room: f64,
    owned: f64,
    payroll: f64,
    carried: f64,
    shipped: f64,
    cost: f64,
    stock: f64,

    fn quote(row: *Row, h: funds.Header, bank: *funds.Bank, area: []const f64, f: *accounts.Firm, local: *const accounts.Branch, r: *const policy.Review) bool {
        row.carried = row.aboard;
        row.shipped = row.transit;
        var received = local.collected;
        if (local.expansion != 0) {
            const at = index(local.expansion, area.len) orelse return false;
            if (area.len - at < 11) return false;
            row.carried = area[at + 7];
            row.shipped = area[at + 8];
            received = area[at + 10];
        }
        if (received > 0) return true;
        row.price = r.quote;
        row.materials = if (f.prior_rate == 0) 0 else if (local.site < 0) r.batch else r.batch * local.weight;
        row.reserves = local.reserves;
        row.owned = local.held;
        row.payroll = local.payroll;
        row.cost = local.production_cost;
        row.stock = local.stock;
        const bill = (row.payroll + row.materials) + row.arrears;
        if (row.balance < 0 and row.advanced == 0 and bill <= @max(0, row.reserves)) return true;
        // Premium advances need the individual port's input stock after
        // construction. The ordinary collateral formula needs no recipe.
        const stock = @max(0, @min(row.owned, row.stock, row.supply + h.months * row.inquiries));
        if (row.item >= 15 and row.ordered > stock and @min(row.bid, row.price) > row.cost * (1 + bank.rate * row.days / h.year)) return true;

        var request = std.mem.zeroes(funds.Request);
        request.item = row.item;
        request.days = row.days;
        request.afloat = row.afloat;
        request.ordered = row.ordered;
        request.bid = row.bid;
        request.deposit = row.deposit;
        request.aboard = row.carried;
        request.transit = row.shipped;
        request.stock = row.stock;
        request.owned = row.owned;
        request.inquiries = row.inquiries;
        request.supply = row.supply;
        request.price = row.price;
        request.cost = row.cost;
        request.turnover = row.turnover;
        request.profit = row.profit;
        request.earnings = row.earnings;
        request.losses = row.losses;
        request.delinquent = row.delinquent;
        request.bad = row.bad;
        request.split = row.split;
        request.payroll = row.payroll;
        request.arrears = row.arrears;
        request.customer = row.customer;
        request.reserves = row.reserves;
        request.advanced = row.advanced;
        request.missed = if (row.blocked != 0) 1 else row.missed;
        request.other_missed = row.other_missed;
        request.existing = if (row.balance < 0) 0 else 1;
        request.balance = @max(0, row.balance);
        row.room = bank.room();
        request.settle(h, bank, &.{}, bill);
        if (request.updated == 0) return true;
        row.paid = request.paid;
        row.amount = request.amount;
        row.shortage = request.shortage;
        row.status = 1;
        if (local.site < 0) {
            f.financed_cash = request.reserves;
        } else {
            f.financed_cash += request.reserves - local.reserves;
        }
        f.financed_advanced += request.advanced;
        return true;
    }
};

fn index(x: f64, limit: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(limit)) and @floor(x) == x)) return null;
    return @intFromFloat(x);
}

// All branches belonging to one firm are consecutive, in posting order.
// Preserve opening_cash and branch.reserves for the prior sales checks.
pub fn run(data: []f64, scratch: []f64) bool {
    if (data.len == 0) return true;
    var rest = data;
    const h = (funds.take(funds.Header, &rest, 1) orelse return false)[0];
    const banks = funds.take(funds.Bank, &rest, h.banks) orelse return false;
    const width = @sizeOf(Row) / 8;
    if (rest.len % width != 0) return false;
    const rows: []Row = @ptrCast(rest);
    var previous: ?*accounts.Firm = null;
    for (rows) |*row| {
        row.status = 0;
        const bank = &banks[index(row.bank, banks.len) orelse return false];
        const first = index(row.start, scratch.len) orelse return false;
        const length = index(row.length, scratch.len - first + 1) orelse return false;
        const area = scratch[first..][0..length];
        if (length < 2) return false;
        const n = index(area[0], (length - 2) / 21 + 1) orelse return false;
        const k = index(row.review, n) orelse return false;
        const at = index(row.firm, length) orelse return false;
        if (at < 2 + n * 21 or length - at < accounts.firm_words) return false;
        const f: *accounts.Firm = @ptrCast(area[at..].ptr);
        if (f.item != row.item) return false;
        if (f.status != 2) continue;
        if (previous != f) {
            f.financed_advanced = 0;
            previous = f;
        }
        const list = accounts.branches(area, f) orelse return false;
        const local = &list[index(row.branch, list.len) orelse return false];
        const r: *const policy.Review = @ptrCast(area[2 + k * 21 ..].ptr);
        if (!row.quote(h, bank, area, f, local, r)) return false;
        if (row.status == 0) f.financed_advanced += row.advanced;
    }
    return true;
}

test "a port revalues its remaining cargo before a sibling finances payroll and materials" {
    const first = 23;
    const shops = first + accounts.firm_words;
    var area: [shops + 2 * accounts.branch_words]f64 = @splat(0);
    area[0] = 1;
    const review: *policy.Review = @ptrCast(&area[2]);
    review.quote = 4;
    review.batch = 8;
    const f: *accounts.Firm = @ptrCast(&area[first]);
    f.item = 7;
    f.first = shops;
    f.count = 2;
    f.status = 2;
    f.prior_rate = 1;
    f.opening_cash = 12;
    f.financed_cash = 12;
    f.financed_advanced = 20;
    const branches: []accounts.Branch = @ptrCast(area[shops..]);
    branches[0].reserves = 12;
    branches[0].stock = 6;
    branches[0].held = 6;
    branches[0].weight = 0.5;
    branches[1].payroll = 4;
    branches[1].stock = 5;
    branches[1].held = 5;
    branches[1].weight = 0.5;
    try std.testing.expectEqual(44 * 8, @sizeOf(Row));
    var input: [17 + 2 * 44]f64 = @splat(0);
    input[0] = 1;
    input[1] = 365;
    input[3] = 3;
    const bank: *funds.Bank = @ptrCast(&input[5]);
    bank.loans = 20;
    bank.equity = 100;
    const requests: []Row = @ptrCast(input[17..]);
    for (requests, 0..) |*row, j| {
        row.item = f.item;
        row.length = area.len;
        row.firm = first;
        row.branch = @floatFromInt(j);
        row.inquiries = 2;
        row.balance = -1;
    }
    requests[0].balance = 20;
    requests[0].advanced = 20;
    try std.testing.expect(run(&input, &area));
    try std.testing.expectEqual(8, requests[0].paid);
    try std.testing.expectEqual(8, requests[1].amount);
    try std.testing.expectEqual(4, requests[1].materials);
    try std.testing.expectEqual(0, bank.cash);
    try std.testing.expectEqual(20, bank.loans);
    try std.testing.expectEqual(12, f.opening_cash);
    try std.testing.expectEqual(12, accounts.initialReserves(f));
    try std.testing.expectEqual(20, accounts.advanced(f));
    try std.testing.expectEqual(12, branches[0].reserves);
    try std.testing.expectEqual(0, branches[1].reserves);
    try std.testing.expect(!run(input[0 .. input.len - 1], &area));
    requests[0].firm = area.len;
    try std.testing.expect(!run(&input, &area));
}
