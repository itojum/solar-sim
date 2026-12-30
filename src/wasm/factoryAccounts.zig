const std = @import("std");
const economy = @import("economy.zig");
const invoices = @import("monthlyInvoices.zig");
const inventory = @import("siteAllocation.zig");
const policy = @import("industrialPolicy.zig");
const business = @import("business.zig");
const pay = @import("goodsPay.zig");

// One ordinary workshop per branch. Split ownership has separate manifests
// and wage claims and stays with the operator ledger at the host.
pub const Branch = extern struct {
    site: f64,
    payroll: f64,
    basis: f64,
    rate: f64,
    lines: f64,
    expansion: f64,
    reserves: f64,
    balance: f64,
    digging: f64,
    prior: f64,
    opening: f64,
    shipped: f64,
    transit: f64,
    collected: f64,
    purchases: f64,
    recent: f64,
    unpaid: f64,
    made: f64,
    used: f64,
    stock: f64,
    spoiled: f64,
    production_cost: f64,
    price: f64,
    held: f64,
    value: f64,
    remaining: f64,
    revenue: f64,
    sold_cost: f64,
    inventory: f64,
    stock_change: f64,
    cost: f64,
    domestic: f64,
    peak: f64,

    fn close(x: *Branch, catalogue: f64) void {
        const min_normal = std.math.floatMin(f64);
        const made = if (x.made >= min_normal) x.made else 0;
        x.peak = if (made > 0) @max(made, x.recent * 0.9) else x.recent;
        const basis = x.basis * x.lines * @max(0.1, x.rate);
        const rate = if (basis > 0) x.payroll / basis else 0;
        const wages = x.payroll - rate * catalogue * x.made * x.digging;
        const made_cost = made * x.production_cost;
        const active = made_cost > 0 and ((made_cost > 1 and std.math.isFinite(wages)) or
            (made_cost >= min_normal and @abs(wages) <= 2) or made_cost > @abs(wages) / std.math.floatMax(f64));
        const produced = made_cost * (if (active) @max(0, 1 + wages / made_cost) else 1);
        const spoilage = @min(x.prior, x.spoiled);
        const loss = if (x.prior <= 0) 0 else if (x.prior < min_normal) x.opening else (x.opening * spoilage) / x.prior;
        const units = @max(0, x.prior - spoilage + made);
        const value = x.opening - loss + produced;
        x.revenue = x.collected;
        x.sold_cost = x.purchases;
        x.remaining = x.shipped;
        var written: f64 = 0;
        if (units < min_normal or (value > 2 and (units <= 1 or !std.math.isFinite(value)) and units <= value / std.math.floatMax(f64))) {
            x.held = 0;
            x.value = 0;
            x.domestic = -1;
            written = x.opening + produced;
        } else {
            const local = @max(0, x.used - x.spoiled - x.unpaid);
            const average = value / units;
            const sold = @min(units, local + x.shipped);
            x.held = @max(0, @min(x.stock, units - sold - x.unpaid));
            x.value = x.held * average;
            written = loss + @max(0, units - sold - x.held) * average;
            x.revenue += sold * x.price;
            x.domestic = @max(0, sold - x.shipped) * x.price;
            x.sold_cost += sold * average;
            x.remaining = @max(0, x.shipped - sold);
        }
        x.inventory = x.value + x.transit;
        x.stock_change = x.inventory - (x.purchases + (x.opening + x.transit));
        x.cost = x.sold_cost + written + (if (active) 0 else wages);
    }
};

pub const Firm = extern struct {
    item: f64,
    first: f64,
    count: f64,
    status: f64, // 0 local, 1 sales only, 2 through payroll
    closed: f64,
    hired: f64,
    office: f64,
    scale: f64,
    netback: f64,
    prior_losses: f64,
    paused: f64,
    prior_rate: f64,
    arrears: f64,
    delinquent: f64,
    earnings: f64,
    turnover: f64,
    opening_cash: f64,
    invoice: f64,
    overhead: f64,
    operating: f64,
    collected: f64,
    revenue: f64,
    inventory: f64,
    sold_cost: f64,
    stock_change: f64,
    transit: f64,
    order: f64,
    local: f64,
    profit: f64,
    cost: f64,
    capacity: f64,
    losses: f64,
    rate: f64,
    reason: f64,
    critical: f64,
    wanted: f64,
    opportunity: f64,
    cash: business.Cash,

    fn close(f: *Firm, r: *const policy.Review, margin_cost: f64, material: f64) void {
        const unit = @max(1e-6, r.fixed);
        f.overhead = r.overhead;
        const booked = f.operating + f.overhead;
        const other = booked + f.stock_change - f.cash.payroll - f.invoice;
        f.order = @min(if (f.office != 0) f.overhead else 0, @max(0, other));
        f.local = @max(0, other - f.order);
        f.profit = f.revenue - booked - @max(0, -other);
        f.cost = f.revenue - f.profit;
        f.capacity = unit * 36;
        if (f.hired != 0) f.opening_cash = unit * 12;
        const float = @max(f.transit, f.cash.float * (1 - 1 / @as(f64, 24)));
        f.cash.float = if (float > 1e-3 * f.capacity) float else 0;
        f.cash.stock_change = f.stock_change;
        f.cash.subsidy = 0;
        f.cash.collected = f.collected;
        f.cash.reserves = f.opening_cash;
        f.cash.plan = 0;
        const margin = @max(r.quote, f.netback) - margin_cost;
        if (f.scale > 0 and f.profit > 0 and f.arrears == 0 and margin > 0 and r.target > r.stock and r.made > 0) {
            const cost = f.scale * 0.019 * material + f.capacity * (0.1 + 0.15 * (r.lines - 1));
            if (120 * @min(r.target - r.stock, 0.05 * r.made / r.lines) * margin >= cost) f.cash.plan = cost;
        }
        var payroll = std.mem.zeroes(business.Payroll);
        business.settleCash(&f.cash, &payroll, f.profit, f.revenue, f.capacity);
        f.critical = r.critical;
        f.wanted = r.wanted;
        f.opportunity = r.opportunity;
        pay.factorySchedule(f, unit);
        f.status = 2;
    }
};

pub const firm_words = @sizeOf(Firm) / 8;
pub const branch_words = @sizeOf(Branch) / 8;
fn index(value: f64, limit: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(limit))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}
pub fn branches(data: []const f64, firm: *const Firm) ?[]const Branch {
    const start = index(firm.first, data.len + 1) orelse return null;
    const n = index(firm.count, (data.len - start) / branch_words + 1) orelse return null;
    return @ptrCast(data[start..][0 .. n * branch_words]);
}
pub fn close(data: []f64, r: *const policy.Review, i: usize, f: *Firm, region: *const economy.Region, next: *const [40]f64, renewal: []const f64, sites: []const f64, bills: []const f64) bool {
    f.status = 0;
    const start = index(f.first, data.len + 1) orelse return false;
    const n = index(f.count, (data.len - start) / branch_words + 1) orelse return false;
    if (n == 0) return true;
    const list: []Branch = @ptrCast(data[start..][0 .. n * branch_words]);
    f.opening_cash = 0;
    f.operating = 0;
    f.collected = 0;
    f.revenue = 0;
    f.inventory = 0;
    f.sold_cost = 0;
    f.stock_change = 0;
    f.transit = 0;
    for (list) |*x| {
        if (x.site >= 0) {
            const local = inventory.siteRow(sites, index(x.site, sites.len) orelse return false) orelse return false;
            x.made = local.output[i];
            x.used = local.used[i];
            x.stock = local.stock[i];
            x.spoiled = region.spoiled[i] * local.portion[i];
            x.unpaid = local.unpaid[i];
        } else {
            x.made = r.made;
            x.used = region.used[i];
            x.stock = r.stock;
            x.spoiled = region.spoiled[i];
        }
        if (x.expansion != -1) x.lines = 1 + renewal[index(x.expansion, renewal.len) orelse return false];
        if (x.balance != -1) x.reserves = renewal[index(x.balance, renewal.len) orelse return false];
        x.production_cost = if (region.costs.enabled[i] != 0) region.costs.total[i] else region.previous_cost[i];
        x.price = region.price[i];
        x.close(r.price);
        f.opening_cash += x.reserves;
        f.operating += x.cost;
        f.collected += x.collected;
        f.revenue += x.revenue;
        f.inventory += x.inventory;
        f.sold_cost += x.sold_cost;
        f.stock_change += x.stock_change;
        f.transit += x.transit;
    }
    if (!std.math.isFinite(f.operating) or !std.math.isFinite(f.inventory)) return true;
    f.status = 1;
    if (f.closed != 0) return true;
    f.invoice = invoices.factoryBill(bills, i) orelse return true;
    f.close(r, list[0].production_cost, next[33]);
    return true;
}

test "settling manufactured stock charges spoilage, unpaid use and idle payroll only once" {
    try std.testing.expectEqual(59 * 8, @sizeOf(Firm));
    try std.testing.expectEqual(33 * 8, @sizeOf(Branch));
    var x = std.mem.zeroes(Branch);
    x.digging = 1;
    x.lines = 1;
    x.rate = 1;
    x.basis = 10;
    x.payroll = 5;
    x.prior = 8;
    x.opening = 16;
    x.shipped = 1;
    x.collected = 7;
    x.purchases = 4;
    x.transit = 3;
    x.made = 5;
    x.production_cost = 2;
    x.price = 4;
    x.used = 6;
    x.unpaid = 1;
    x.spoiled = 2;
    x.stock = 6;
    x.close(2);
    try std.testing.expectEqual(23, x.revenue);
    try std.testing.expectEqual(12, x.domestic);
    try std.testing.expectEqual(12, x.sold_cost);
    try std.testing.expectEqual(18, x.cost);
    try std.testing.expectEqual(6, x.held);
    try std.testing.expectEqual(15, x.inventory);
    try std.testing.expectEqual(-8, x.stock_change);
    try std.testing.expectEqual(5, x.peak);
    x = std.mem.zeroes(Branch);
    x.payroll = 5;
    x.close(2);
    try std.testing.expectEqual(5, x.cost);
    try std.testing.expectEqual(0, x.inventory);
    try std.testing.expectEqual(-1, x.domestic);
}

test "actual renewal balance limits the dividend before a profitable restart" {
    var f = std.mem.zeroes(Firm);
    f.opening_cash = 40;
    f.revenue = 15;
    f.operating = 9;
    f.cash.payroll = 2;
    f.invoice = 4;
    f.office = 1;
    f.paused = 1;
    f.cash.tax = 0.2;
    var review = std.mem.zeroes(policy.Review);
    review.fixed = 1;
    review.overhead = 1;
    review.opportunity = 1;
    f.close(&review, 2, 3);
    try std.testing.expectEqual(5, f.profit);
    try std.testing.expectEqual(1, f.order);
    try std.testing.expectEqual(3, f.local);
    try std.testing.expectEqual(8, f.cash.dividend);
    try std.testing.expectEqual(36, f.cash.reserves);
    try std.testing.expectEqual(2, f.cash.disbursed);
    try std.testing.expectEqual(0.35, f.rate);
    try std.testing.expectEqual(9, f.reason);
}
