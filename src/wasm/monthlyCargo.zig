const std = @import("std");
const accounts = @import("factoryAccounts.zig");
const funds = @import("cargoFunds.zig");
const economy = @import("economy.zig");
const sites = @import("siteAllocation.zig");
const projects = @import("monthlyProjects.zig");
const reclaim = @import("monthlyReclaim.zig");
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
    days: f64, // After a premium quote, the quantity that can be made now.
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
    recipe: f64,

    fn quote(row: *Row, h: funds.Header, bank: *funds.Bank, area: []const f64, f: *accounts.Firm, local: *const accounts.Branch, r: *const policy.Review, data: []const f64) bool {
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
        if (received > 0) {
            if (row.advanced > 0 and row.balance > 0) {
                row.status = 4;
                row.amount = received;
                row.recipe = 0;
            }
            return true;
        }
        row.price = r.quote;
        row.materials = if (f.prior_rate == 0) 0 else if (local.site < 0) r.batch else r.batch * local.weight;
        row.reserves = local.reserves;
        row.owned = local.held;
        row.payroll = local.payroll;
        row.cost = local.production_cost;
        row.stock = local.stock;
        const bill = (row.payroll + row.materials) + row.arrears;
        if (row.balance < 0 and row.advanced == 0 and bill <= @max(0, row.reserves)) {
            row.status = 3;
            return true;
        }
        // Divide open orders into the ordinary and immediately buildable
        // tranches using this actual port's stock, not the district pool.
        const stock = @max(0, @min(row.owned, row.stock, row.supply + h.months * row.inquiries));
        var parts: []const funds.Input = &.{};
        const premium = row.item >= 15 and row.ordered > stock and @min(row.bid, row.price) > row.cost * (1 + bank.rate * row.days / h.year);
        if (premium) {
            if (row.recipe == 0) return true;
            const start = index(row.recipe, data.len) orelse return false;
            if (data.len - start < 3) return false;
            const n = index(data[start + 2], (data.len - start - 3) / 5 + 1) orelse return false;
            parts = @ptrCast(data[start + 3 + n ..][0 .. 4 * n]);
        }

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
        row.days = -1;
        request.settle(h, bank, parts, bill, &row.days);
        if (request.updated == 0) {
            if (!premium) row.status = 3;
            return true;
        }
        row.paid = request.paid;
        row.amount = request.amount;
        row.shortage = request.shortage;
        row.status = if (premium) 2 else 1;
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

const header = 7;
const width = @sizeOf(Row) / 8;

// The order list is sparse and follows the market order. Move a cursor
// along it while the local production, recycling and expansion ledgers
// are still available. No copying of full site stocks is required.
pub fn inputs(data: []f64, scratch: []const f64, review: []const f64, region: *const economy.Region, allocation: []const f64, next: *const [40]f64, development: []const f64, recycling: []const f64) bool {
    if (data.len == 0 or review.len == 0) return true;
    if (data.len < header or @intFromPtr(review.ptr) < @intFromPtr(scratch.ptr)) return false;
    const start: f64 = @floatFromInt((@intFromPtr(review.ptr) - @intFromPtr(scratch.ptr)) / 8);
    const end = index(data[5], data.len + 1) orelse return false;
    var pos = index(data[6], data.len + 1) orelse return false;
    if (pos < end) return false;
    while (pos < data.len) {
        if (data.len - pos < 3) return false;
        const at = index(data[pos], end) orelse return false;
        if (at < header or end - at < width) return false;
        const row: *Row = @ptrCast(data[at..].ptr);
        if (row.start != start) break;
        const site = if (region.is_district != 0) index(data[pos + 1], allocation.len) orelse return false else 0;
        const local = if (region.is_district != 0) sites.siteRow(allocation, site) orelse return false else null;
        const stock = if (local) |s| &s.stock else &region.stock;
        const built = projects.result(development, site);
        const recycled = reclaim.receipt(recycling, site);
        const n = index(data[pos + 2], (data.len - pos - 3) / 5 + 1) orelse return false;
        const parts: []funds.Input = @ptrCast(data[pos + 3 + n ..][0 .. 4 * n]);
        for (parts, data[pos + 3 ..][0..n]) |*part, key| {
            const i = index(key, 40) orelse return false;
            if (i >= 5) part.price = next[i];
            part.stock = stock[i];
            if (built) |p| {
                for (projects.ids, 0..) |id, k| {
                    if (id != i) continue;
                    part.stock = if (i < 5) p.stock[k].local else p.stock[k].quantity;
                    break;
                }
            }
            if (recycled) |r| {
                if (i == 2) part.stock = r.stock;
                if (r.retired > 0) {
                    if (i == 1) part.stock = r.metal.held;
                    if (i == 9) part.stock = r.copper.held;
                    if (i == 18) part.stock = r.resin.held;
                }
            }
        }
        row.recipe = @floatFromInt(pos);
        pos += 3 + 5 * n;
    }
    data[6] = @floatFromInt(pos);
    return true;
}

// All branches belonging to one firm are consecutive, in posting order.
// Preserve opening_cash and branch.reserves for the prior sales checks.
pub fn run(data: []f64, scratch: []f64) bool {
    if (data.len == 0) return true;
    if (data.len < header or data[6] != @as(f64, @floatFromInt(data.len))) return false;
    const end = index(data[5], data.len + 1) orelse return false;
    if (end < header) return false;
    const h: funds.Header = @as(*const funds.Header, @ptrCast(data.ptr)).*;
    var rest = data[header..end];
    const banks = funds.take(funds.Bank, &rest, h.banks) orelse return false;
    if (rest.len % width != 0) return false;
    const rows: []Row = @ptrCast(rest);
    var previous: ?*accounts.Firm = null;
    // Reuse the consumed recipe cursor for a sparse list of arrivals.
    var arrival = &data[6];
    arrival.* = 0;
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
        if (!row.quote(h, bank, area, f, local, r, data)) return false;
        if (row.status == 4) {
            arrival.* = @floatFromInt((@intFromPtr(row) - @intFromPtr(data.ptr)) / 8);
            arrival = &row.recipe;
        }
        if (row.status != 1 and row.status != 2) f.financed_advanced += row.advanced;
    }
    return true;
}

// After wages, arrivals at different ports retire principal in branch
// order from the same pooled cash. The original wage results stay intact.
pub fn repay(data: []f64, scratch: []const f64, review: []f64) bool {
    if (data.len == 0 or review.len == 0) return true;
    if (data.len < header or @intFromPtr(review.ptr) < @intFromPtr(scratch.ptr)) return false;
    const start: f64 = @floatFromInt((@intFromPtr(review.ptr) - @intFromPtr(scratch.ptr)) / 8);
    while (data[6] != 0) {
        const at = index(data[6], data.len) orelse return false;
        if (at < header or data.len - at < width) return false;
        const row: *Row = @ptrCast(data[at..].ptr);
        if (row.start != start) break;
        if (row.status != 4 or (row.recipe != 0 and row.recipe <= data[6])) return false;
        data[6] = row.recipe;
        const k = index(row.firm, review.len) orelse return false;
        if (review.len - k < accounts.firm_words) return false;
        const f: *accounts.Firm = @ptrCast(review[k..].ptr);
        if (f.status != 2 or f.item != row.item) return false;
        row.reserves = f.post_cargo_cash;
        if (f.cash.arrears != 0 or !(row.reserves > 0)) {
            row.status = 0;
            continue;
        }
        row.paid = @min(row.amount, row.balance, row.reserves);
        f.post_cargo_cash -= row.paid;
        f.post_cargo_advanced = if (f.claims > 0) @max(0, f.post_cargo_advanced - row.paid) else if (row.balance - row.paid > 1e-9) row.balance - row.paid else 0;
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
    try std.testing.expectEqual(45 * 8, @sizeOf(Row));
    var input: [19 + 2 * width]f64 = @splat(0);
    input[0] = 1;
    input[1] = 365;
    input[3] = 3;
    input[5] = input.len;
    input[6] = input.len;
    const bank: *funds.Bank = @ptrCast(&input[7]);
    bank.loans = 20;
    bank.equity = 100;
    const requests: []Row = @ptrCast(input[19..]);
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

test "a premium advance uses only the dispatch port's covered order and available materials" {
    const firm_at = 23;
    const branch_at = firm_at + accounts.firm_words;
    var area: [branch_at + accounts.branch_words]f64 = @splat(0);
    area[0] = 1;
    const review: *policy.Review = @ptrCast(&area[2]);
    review.quote = 10;
    const f: *accounts.Firm = @ptrCast(&area[firm_at]);
    f.item = 15;
    f.first = branch_at;
    f.count = 1;
    f.status = 2;
    f.prior_rate = 1;
    const port: *accounts.Branch = @ptrCast(&area[branch_at]);
    port.site = 1;
    port.payroll = 90;
    port.production_cost = 2;

    const end = 19 + width;
    var data: [end + 3 + 5]f64 = @splat(0);
    data[0..7].* = .{ 1, 365, 0.45, 3, 0, end, end };
    const bank: *funds.Bank = @ptrCast(&data[7]);
    bank.cash = 100;
    bank.equity = 1000;
    const row: *Row = @ptrCast(&data[19]);
    row.item = 15;
    row.firm = firm_at;
    row.length = area.len;
    row.bid = 10;
    row.ordered = 10;
    row.balance = -1;
    data[end..].* = .{ 19, 1, 1, 7, 1, 0, 0, 0 };

    var region = std.mem.zeroes(economy.Region);
    region.is_district = 1;
    region.stock[7] = 100;
    var next: [40]f64 = @splat(0);
    next[7] = 4;
    const site_words = @sizeOf(sites.Site) / 8;
    var journal: [172 + 2 * site_words]f64 = @splat(0);
    journal[0] = 2;
    journal[5] = 1;
    const local: *sites.Site = @ptrCast(&journal[172 + site_words]);
    local.stock[7] = 6;
    try std.testing.expect(!run(&data, &area));
    try std.testing.expect(inputs(&data, &area, &area, &region, &journal, &next, &.{}, &.{}));
    try std.testing.expect(run(&data, &area));
    // 25% of the order, plus replacement of the deposit-free tranche on
    // the six units this port can make (24 instead of 15).
    try std.testing.expectEqual(2, row.status);
    try std.testing.expectEqual(34, row.amount);
    try std.testing.expectEqual(6, row.days);
    try std.testing.expectEqual(34, f.financed_cash);
    try std.testing.expectEqual(34, f.financed_advanced);
}

test "two landed cargoes retire debt in port order after wages, arrears prevent both payments" {
    const first = 23;
    const shops = first + accounts.firm_words;
    var area: [shops + 2 * accounts.branch_words]f64 = @splat(0);
    area[0] = 1;
    const f: *accounts.Firm = @ptrCast(&area[first]);
    f.item = 7;
    f.first = shops;
    f.count = 2;
    f.claims = 1;
    f.status = 2;
    const branches: []accounts.Branch = @ptrCast(area[shops..]);
    branches[0].collected = 6;
    branches[1].collected = 12;
    var input: [19 + 2 * width]f64 = @splat(0);
    const requests: []Row = @ptrCast(input[19..]);
    for (requests, 0..) |*row, j| {
        row.item = f.item;
        row.length = area.len;
        row.firm = first;
        row.branch = @floatFromInt(j);
        row.advanced = 8;
        row.balance = 8;
    }
    for (0..2) |arrears| {
        input[0..7].* = .{ 1, 365, 0.45, 3, 0, input.len, input.len };
        try std.testing.expect(run(&input, &area));
        try std.testing.expectEqual(16, f.financed_advanced);
        f.cash.reserves = 10;
        f.cash.arrears = @floatFromInt(arrears);
        f.post_cargo_cash = f.cash.reserves;
        f.post_cargo_advanced = f.financed_advanced;
        try std.testing.expect(repay(&input, &area, &area));
        try std.testing.expectEqual(0, input[6]);
        try std.testing.expectEqual(10, f.cash.reserves);
        if (arrears == 0) {
            try std.testing.expectEqual(6, requests[0].paid);
            try std.testing.expectEqual(4, requests[1].paid);
            try std.testing.expectEqual(0, f.post_cargo_cash);
            try std.testing.expectEqual(6, f.post_cargo_advanced);
        } else {
            try std.testing.expectEqual(0, requests[0].status);
            try std.testing.expectEqual(0, requests[1].status);
            try std.testing.expectEqual(10, f.post_cargo_cash);
            try std.testing.expectEqual(16, f.post_cargo_advanced);
        }
    }
}
