// An operating firm closes once, but its sale belongs to the dispatch
// branch and its employees retain their own wage claims. Keep the initial
// balances for validation after the deferred subsidy and cargo payments.
const std = @import("std");
const reviews = @import("monthlyReview.zig");
const accounts = @import("factoryAccounts.zig");
const regional = @import("regionalFirms.zig");
const take = @import("siteUpkeep.zig").take;

const Group = extern struct {
    item: f64,
    opening: f64,
    scale: f64,
    split: f64,
    firm: regional.Firm,
};
const Entry = extern struct {
    opening: f64,
    scale: f64,
    split: f64,
    prior: f64,
    payroll: f64,
    weight: f64,
    revenue: f64,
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

fn project(g: *Group, list: []Entry, x: *const accounts.Firm, sales: []const accounts.Branch) void {
    if (list.len != sales.len) return;
    const f = &g.firm;
    f.mode = 1;
    f.paid = x.cash.disbursed;
    f.due = x.cash.payroll;
    f.reserves = x.cash.reserves;
    f.arrears = x.cash.arrears;
    f.revenue = x.revenue;
    f.cost = x.cost;
    f.capacity = x.capacity;
    f.earnings = x.cash.earnings;
    f.turnover = x.cash.turnover;
    f.subsidy = x.cash.subsidy;
    const repaid = @max(0, f.paid - f.due);
    const extra = @max(0, f.due - f.paid);
    var prior: f64 = 0;
    if (repaid != 0 or f.due == 0) {
        for (list) |e| prior += e.prior;
    }
    for (list, sales) |*e, sale| {
        e.revenue = sale.revenue;
        e.arrears = e.prior;
        const wages = regional.payroll(f.*, e, extra, repaid, prior);
        e.unpaid = wages.unpaid;
        e.recovery = wages.recovery;
        regional.claims(f.*, e);
    }
}

pub fn run(data: []f64, review: []const f64) bool {
    var rest = data;
    while (rest.len > 0) {
        const g = &(take(Group, &rest, 1) orelse return false)[0];
        const list = take(Entry, &rest, g.firm.count) orelse return false;
        if (list.len == 0 or !(g.item >= 5 and g.item < 40 and @floor(g.item) == g.item)) return false;
        g.opening = 0;
        g.scale = 0;
        g.split = 0;
        g.firm.mode = 0;
        const firm = reviews.factoryAccounts(review, @intFromFloat(g.item));
        const sales = if (firm) |f| accounts.branches(review, f) else null;
        for (list, 0..) |*e, j| {
            if (sales) |rows| {
                if (rows.len == list.len) e.opening = rows[j].reserves;
            }
            g.opening += e.opening;
            g.scale += e.scale;
            if (e.split != 0) g.split = 1;
        }
        if (g.split == 0 and sales != null) project(g, list, firm.?, sales.?);
    }
    return true;
}

test "monthly branches retain local arrears and allocate cost by sales" {
    try std.testing.expectEqual(17 * 8, @sizeOf(Group));
    try std.testing.expectEqual(19 * 8, @sizeOf(Entry));
    var g = std.mem.zeroes(Group);
    var list = std.mem.zeroes([2]Entry);
    var x = std.mem.zeroes(accounts.Firm);
    var sales = std.mem.zeroes([2]accounts.Branch);
    x.cash.payroll = 20;
    x.cash.disbursed = 24;
    x.cash.reserves = 16;
    x.cash.earnings = 8;
    x.cost = 12;
    x.revenue = 16;
    sales[0].revenue = 12;
    sales[1].revenue = 4;
    list[0].weight = 0.5;
    list[1].weight = 0.5;
    list[0].payroll = 15;
    list[1].payroll = 5;
    list[0].prior = 1;
    list[1].prior = 7;
    project(&g, &list, &x, &sales);
    try std.testing.expectEqual(9, list[0].cost);
    try std.testing.expectEqual(1, list[1].profit);
    try std.testing.expectEqual(15.5, list[0].paid);
    try std.testing.expectEqual(8.5, list[1].paid);
    try std.testing.expectEqual(3.5, list[1].arrears);
    try std.testing.expectEqual(8, list[1].reserves);
    try std.testing.expectEqual(4, list[0].earnings);
}

test "monthly branches retain fresh scale and cash even when the sale needs local pricing" {
    var data: [17 + 19 * 2]f64 = @splat(0);
    data[0] = 6;
    data[4] = 2;
    data[17..20].* = .{ 3, 6, 0 };
    data[36..39].* = .{ 7, 4, 1 };
    try std.testing.expect(run(&data, &.{}));
    try std.testing.expectEqualSlices(f64, &.{ 10, 10, 1, 2, 0 }, data[1..6]);
    try std.testing.expect(!run(data[0..54], &.{}));
}
