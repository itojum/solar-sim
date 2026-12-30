// A regional firm and its branches already supplied opening balances,
// sales, payroll and claim weights in monthlyReview. Write only the
// payments to each workplace, in the original order.
const std = @import("std");
const accounts = @import("factoryAccounts.zig");
const regional = @import("regionalFirms.zig");

const Entry = extern struct {
    unpaid: f64,
    recovery: f64,
    reserves: f64,
    arrears: f64,
    paid: f64,
    cost: f64,
    profit: f64,
    capacity: f64,
    earnings: f64,
    turnover: f64,
    raised: f64,
    subsidy: f64,
};
const width = @sizeOf(Entry) / 8;

fn project(list: []Entry, x: *const accounts.Firm, sales: []const accounts.Branch) void {
    const f = regional.Firm{
        .mode = 1,
        .count = x.count,
        .paid = x.cash.disbursed,
        .due = x.cash.payroll,
        .reserves = x.post_cargo_cash,
        .arrears = x.cash.arrears,
        .revenue = x.revenue,
        .cost = x.cost,
        .capacity = x.capacity,
        .earnings = x.cash.earnings,
        .turnover = x.cash.turnover,
        .raised = x.raised,
        .subsidy = x.cash.subsidy,
    };
    const repaid = @max(0, f.paid - f.due);
    const extra = @max(0, f.due - f.paid);
    var prior: f64 = 0;
    if (repaid != 0 or f.due == 0) {
        for (sales) |sale| prior += sale.arrears;
    }
    for (list, sales) |*e, sale| {
        var local: regional.Branch = undefined;
        local.weight = sale.weight;
        local.payroll = sale.payroll;
        local.arrears = sale.arrears;
        local.revenue = sale.revenue;
        const wages = regional.payroll(f, &local, extra, repaid, prior);
        regional.claims(f, &local);
        e.* = .{
            .unpaid = wages.unpaid,
            .recovery = wages.recovery,
            .reserves = local.reserves,
            .arrears = local.arrears,
            .paid = local.paid,
            .cost = local.cost,
            .profit = local.profit,
            .capacity = local.capacity,
            .earnings = local.earnings,
            .turnover = local.turnover,
            .raised = local.raised,
            .subsidy = local.subsidy,
        };
    }
}

fn index(x: f64, limit: usize) ?usize {
    if (!(x >= 0 and x <= @as(f64, @floatFromInt(limit))) or @floor(x) != x) return null;
    return @intFromFloat(x);
}

pub fn run(data: []f64, review: []const f64) bool {
    if (data.len < 1 or review.len < 2) return false;
    const start = index(data[0], review.len) orelse return false;
    const n = index(review[0], (review.len - start) / accounts.firm_words) orelse return false;
    if (start < 2 + n * 21) return false;
    const firms: []const accounts.Firm = @ptrCast(review[start..][0 .. n * accounts.firm_words]);
    var cursor: usize = 1;
    for (firms) |*firm| {
        if (firm.claims == 0) continue;
        if (firm.claims != @as(f64, @floatFromInt(cursor))) return false;
        const count = index(firm.count, (data.len - cursor) / width) orelse return false;
        const end = cursor + count * width;
        if (firm.status == 2) {
            if (!std.math.isFinite(firm.settlement_reserves)) return false;
            const sales = accounts.branches(review, firm) orelse return false;
            project(@ptrCast(data[cursor..end]), firm, sales);
        }
        cursor = end;
    }
    return cursor == data.len;
}

test "read payroll and sales directly from the factory rows, reject a truncated claim" {
    try std.testing.expectEqual(12 * 8, @sizeOf(Entry));
    const start = 2 + 21;
    const first = start + accounts.firm_words;
    var review: [first + 2 * accounts.branch_words]f64 = @splat(0);
    review[0] = 1;
    const x: *accounts.Firm = @ptrCast(review[start..].ptr);
    x.first = first;
    x.count = 2;
    x.claims = 1;
    x.status = 2;
    x.cash.payroll = 20;
    x.cash.disbursed = 24;
    x.cash.reserves = 20;
    x.post_cargo_cash = 16;
    x.cash.subsidy = 6;
    x.cash.earnings = 8;
    x.cost = 12;
    x.revenue = 16;
    const sales: []accounts.Branch = @ptrCast(review[first..]);
    sales[0].revenue = 12;
    sales[1].revenue = 4;
    sales[0].weight = 0.5;
    sales[1].weight = 0.5;
    sales[0].payroll = 15;
    sales[1].payroll = 5;
    sales[0].arrears = 1;
    sales[1].arrears = 7;
    var data: [1 + width * 2]f64 = @splat(0);
    data[0] = start;
    x.settlement_reserves = std.math.nan(f64);
    try std.testing.expect(!run(&data, &review));
    x.settlement_reserves = 13;
    try std.testing.expect(run(&data, &review));
    const list: []const Entry = @ptrCast(data[1..]);
    try std.testing.expectEqual(3, list[0].subsidy);
    try std.testing.expectEqual(9, list[0].cost);
    try std.testing.expectEqual(1, list[1].profit);
    try std.testing.expectEqual(15.5, list[0].paid);
    try std.testing.expectEqual(8.5, list[1].paid);
    try std.testing.expectEqual(3.5, list[1].arrears);
    try std.testing.expectEqual(8, list[1].reserves);
    try std.testing.expectEqual(4, list[0].earnings);
    try std.testing.expect(!run(data[0 .. data.len - 1], &review));
    try std.testing.expect(!run(&data, review[0 .. review.len - 1]));
    x.claims = 2;
    try std.testing.expect(!run(&data, &review));
    x.claims = 1;
    x.status = 0;
    data[1] = 42;
    try std.testing.expect(run(&data, &review));
    try std.testing.expectEqual(42, data[1]);
}
