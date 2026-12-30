const std = @import("std");
const economy = @import("economy.zig");
const invoices = @import("monthlyInvoices.zig");
const inventory = @import("siteAllocation.zig");
const policy = @import("industrialPolicy.zig");
const business = @import("business.zig");
const upkeep = @import("monthlyUpkeep.zig");
const projects = @import("monthlyProjects.zig");
const pay = @import("goodsPay.zig");

// Only branches with departures or arrivals need a cargo row. The first
// six fields are immutable until posting validates the real dispatch port.
pub const Manifest = extern struct {
    branch: f64,
    loaded: f64,
    landed: f64,
    paid: f64,
    aboard: f64,
    transit: f64,
    remaining: f64,
    carried: f64,
    owned: f64,
    value: f64,
    receipts: f64,

    fn settle(m: *Manifest, x: *Branch, own: f64, average: f64) f64 {
        const sent = @min(own, m.loaded);
        m.carried = m.aboard + m.loaded;
        m.owned = m.transit + sent;
        m.value = x.transit + sent * average;
        m.remaining = m.paid;
        m.receipts = x.collected;
        if (m.landed != 0) {
            const known = @min(m.landed, m.carried);
            const part = if (m.carried > 0) known / m.carried else 0;
            const units = m.owned * part;
            const share = if (known > 0) @min(1, units / known) else 0;
            const cost = m.value * part;
            const sold = m.paid * (known / m.landed) * share;
            if (known < m.landed) {
                const old = m.paid * (1 - known / m.landed);
                x.remaining += old;
                m.remaining -= old;
            }
            if (part >= 1 - 1e-12) {
                m.carried = 0;
                m.owned = 0;
                m.value = 0;
            } else {
                m.carried -= known;
                m.owned -= units;
                m.value -= cost;
            }
            m.remaining = @max(0, m.remaining - sold);
            m.receipts += sold * x.price;
            x.revenue += sold * x.price;
            x.sold_cost += cost;
        }
        return sent;
    }
};
const manifest_words = @sizeOf(Manifest) / 8;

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
    scale: f64,
    arrears: f64,
    weight: f64,

    pub fn close(x: *Branch, catalogue: f64, manifest: ?*Manifest) void {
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
        const empty = units < min_normal or (value > 2 and (units <= 1 or !std.math.isFinite(value)) and units <= value / std.math.floatMax(f64));
        const local = @max(0, x.used - x.spoiled - x.unpaid);
        const average = if (empty) 0 else value / units;
        const sent = if (manifest) |m| m.settle(x, if (empty) 0 else units - @min(units, local + x.shipped), average) else 0;
        if (empty) {
            x.held = 0;
            x.value = 0;
            x.domestic = -1;
            written = x.opening + produced;
        } else {
            const sold = @min(units - sent, local + x.remaining);
            x.held = @max(0, @min(x.stock, units - sent - sold - x.unpaid));
            x.value = x.held * average;
            written = loss + @max(0, units - sent - sold - x.held) * average;
            x.revenue += sold * x.price;
            x.domestic = @max(0, sold - x.remaining) * x.price;
            x.sold_cost += sold * average;
            x.remaining = @max(0, x.remaining - sold);
        }
        x.inventory = x.value + (if (manifest) |m| m.value else x.transit);
        x.stock_change = x.inventory - (x.purchases + (x.opening + x.transit));
        x.cost = x.sold_cost + written + (if (active) 0 else wages);
    }
};

pub const Firm = extern struct {
    item: f64,
    first: f64,
    count: f64,
    status: f64, // input: manifest count. Output: 0 local, 1 sales only, 2 profit available
    wage_adjustment: f64,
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
    robot_order: f64,
    hours: f64,
    wage: f64,
    raised: f64,
    claims: f64,
    unit: f64,
    settlement_reserves: f64,
    financed_cash: f64,
    financed_advanced: f64,
    post_cargo_cash: f64,
    post_cargo_advanced: f64,

    fn close(f: *Firm, r: *const policy.Review, margin_cost: f64, material: f64, robot_price: f64) void {
        const unit = @max(1e-6, r.fixed);
        f.overhead = r.overhead;
        const booked = f.operating + f.overhead;
        const other = booked + f.stock_change - f.cash.payroll - f.invoice;
        f.order = @min(if (f.office != 0) f.overhead else 0, @max(0, other));
        f.local = @max(0, other - f.order);
        f.profit = f.revenue - booked - @max(0, -other);
        f.cost = f.revenue - f.profit;
        f.capacity = unit * 36;
        f.unit = unit;
        // Reject an unfinished projection even when all the previous
        // month's output fields in reused memory happen to match.
        f.settlement_reserves = std.math.nan(f64);
        f.cash.earnings = f.earnings;
        f.cash.turnover = f.turnover;
        f.cash.arrears = f.arrears;
        f.cash.delinquent = f.delinquent;
        // The common wage book is adjusted later, in posting order.
        f.cash.income_rate = 0;
        const float = @max(f.transit, f.cash.float * (1 - 1 / @as(f64, 24)));
        f.cash.float = if (float > 1e-3 * f.capacity) float else 0;
        f.cash.stock_change = f.stock_change;
        f.cash.subsidy = 0;
        f.cash.collected = f.collected;
        f.financed_cash = f.opening_cash;
        f.financed_advanced = f.cash.advanced;
        f.cash.reserves = initialReserves(f);
        f.cash.plan = 0;
        const margin = @max(r.quote, f.netback) - margin_cost;
        if (f.scale > 0 and f.profit > 0 and f.arrears == 0 and margin > 0 and r.target > r.stock and r.made > 0) {
            const cost = f.scale * 0.019 * material + f.capacity * (0.1 + 0.15 * (r.lines - 1));
            if (120 * @min(r.target - r.stock, 0.05 * r.made / r.lines) * margin >= cost) f.cash.plan = cost;
        }
        if (f.profit > 0 and f.arrears == 0 and f.robot_order > 0 and robot_price > 0) {
            const earned = if (f.cash.workers != 0) (f.profit + f.cash.payroll) / f.cash.workers else 0;
            const worth = (200 / f.hours) * @max(f.wage, earned) * 48;
            if (robot_price <= worth) f.cash.plan += @min(f.robot_order * robot_price, 0.1 * f.capacity);
        }
        f.critical = r.critical;
        f.wanted = r.wanted;
        f.opportunity = r.opportunity;
        f.status = 2;
    }
};

// A new operator receives twelve months of overhead when the sales
// account is booked. Keep the physical opening for the branch check.
pub fn initialReserves(f: *const Firm) f64 {
    return if (f.hired != 0) f.unit * 12 else f.financed_cash;
}

pub fn advanced(f: *const Firm) f64 {
    return f.financed_advanced;
}

// Called once after the district's cargo finance and the national grants
// have been decided. Neither payment is revenue or changes taxable profit.
pub fn settle(f: *Firm, subsidy: f64, reserves: f64, principal: f64) void {
    f.settlement_reserves = reserves;
    f.cash.reserves = reserves;
    f.cash.advanced = principal;
    f.cash.subsidy = subsidy;
    if (subsidy != 0) f.cash.plan = 0;
    var payroll = std.mem.zeroes(business.Payroll);
    f.wage_adjustment = business.settleCashDelta(&f.cash, &payroll, f.profit, f.revenue, f.capacity);
    pay.factorySchedule(f, f.unit);
    // Suppliers are paid after wages and before secured cargo loans. The
    // exact local payments still have to match before the bank posts.
    f.post_cargo_cash = f.cash.reserves;
    if (f.cash.arrears == 0 and f.cash.merchant_due > 0 and f.cash.reserves > 0)
        f.post_cargo_cash -= @min(@max(0, f.cash.reserves - f.cash.customer_funds), f.cash.merchant_due);
    f.post_cargo_advanced = f.cash.advanced;
}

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
// Read the post-production inventory already available in this same call.
// The dock losses are recorded in component order immediately before the
// asset weights. Other projects leave the corresponding warehouse untouched.
pub const Meters = struct {
    housing: []const f64 = &.{},
    capital: []f64 = &.{},
    warehouses: []const f64 = &.{},
    academy: []const f64 = &.{},
};

pub const Changes = struct {
    meters: Meters = .{},
    assets: []const @import("siteUpkeep.zig").Site,
    docks: []const f64,
    development: []const f64,

    pub fn read(data: []f64, development: []const f64, count: f64) ?Changes {
        if (data.len == 0) return .{ .assets = &.{}, .docks = &.{}, .development = development };
        const n = index(count, data.len) orelse return null;
        const assets = upkeep.assets(data, n) orelse return null;
        const tail = upkeep.weights(data, n) orelse return null;
        const end = data.len - tail.len;
        if (end < 4 * n) return null;
        return .{ .assets = assets, .docks = data[end - 4 * n .. end], .development = development };
    }

    fn loss(c: *const Changes, i: usize, initial: f64) f64 {
        const slot = switch (i) {
            34...36 => i - 34,
            24 => 3,
            else => return initial,
        };
        const n = c.assets.len;
        var total = initial;
        for (c.docks[slot * n ..][0..n]) |q| total += q;
        return total;
    }

    fn apply(c: *const Changes, x: *Branch, i: usize, site: usize) void {
        if (i == 24) {
            if (@import("monthlyAcademy.zig").consumption(c.meters.academy, site, .components)) |meter| {
                x.stock = meter[0];
                x.used = meter[1];
                return;
            }
        }
        if (i == 33 and c.meters.warehouses.len >= 4 * (site + 1)) {
            x.stock = c.meters.warehouses[4 * site];
            x.used = c.meters.warehouses[4 * site + 1];
        } else if (i == 33 and c.meters.housing.len >= 1 + 5 * (site + 1)) {
            x.stock = c.meters.housing[1 + 5 * site + 2];
            x.used = c.meters.housing[1 + 5 * site + 3];
        } else if (i == 33 and site < c.assets.len) {
            x.stock = c.assets[site].held;
            x.used = c.assets[site].used;
        }
        if (c.development.len == 0) return;
        inline for (projects.ids, 0..) |id, k| {
            if (id >= 5 and id == i) {
                if (projects.result(c.development, site)) |p| {
                    x.stock = p.stock[k].quantity;
                    x.used = p.stock[k].used;
                }
                return;
            }
        }
    }
};

pub fn close(data: []f64, r: *const policy.Review, i: usize, f: *Firm, region: *const economy.Region, next: *const [40]f64, renewal: []const f64, sites: []const f64, bills: []const f64, changes: *const Changes) bool {
    const shipments = f.status;
    f.status = 0;
    const start = index(f.first, data.len + 1) orelse return false;
    const n = index(f.count, (data.len - start) / branch_words + 1) orelse return false;
    if (n == 0) return true;
    const list: []Branch = @ptrCast(data[start..][0 .. n * branch_words]);
    const tail = data[start + n * branch_words ..];
    const count = index(shipments, tail.len / manifest_words + 1) orelse return false;
    var cargo: []Manifest = @ptrCast(tail[0 .. count * manifest_words]);
    f.opening_cash = 0;
    f.operating = 0;
    f.collected = 0;
    f.revenue = 0;
    f.inventory = 0;
    f.sold_cost = 0;
    f.stock_change = 0;
    f.transit = 0;
    const loss = changes.loss(i, region.spoiled[i]);
    for (list, 0..) |*x, j| {
        const manifest: ?*Manifest = if (cargo.len > 0 and cargo[0].branch == @as(f64, @floatFromInt(j))) &cargo[0] else null;
        if (manifest != null) cargo = cargo[1..];
        const site = if (x.site >= 0) index(x.site, sites.len) orelse return false else 0;
        if (x.site >= 0) {
            const local = inventory.siteRow(sites, site) orelse return false;
            x.made = local.output[i];
            x.used = local.used[i];
            x.stock = local.stock[i];
            x.spoiled = loss * local.portion[i];
            x.unpaid = local.unpaid[i];
        } else {
            x.made = r.made;
            x.used = region.used[i];
            x.stock = r.stock;
            x.spoiled = loss;
        }
        changes.apply(x, i, site);
        if (x.expansion != -1) x.lines = 1 + renewal[index(x.expansion, renewal.len) orelse return false];
        // Reuse the consumed renewal link for the manifest lookup. Both
        // TS passes can address it directly, without a separate map.
        x.expansion = if (manifest != null) @floatFromInt(start + n * branch_words + (count - cargo.len - 1) * manifest_words) else 0;
        if (x.balance != -1) x.reserves = renewal[index(x.balance, renewal.len) orelse return false];
        if (changes.meters.capital.len != 0) x.reserves = @import("monthlyCapital.zig").balance(changes.meters.capital, site, i, x.reserves);
        x.production_cost = if (region.costs.enabled[i] != 0) region.costs.total[i] else region.previous_cost[i];
        x.price = region.price[i];
        x.close(r.price, manifest);
        f.opening_cash += x.reserves;
        f.operating += x.cost;
        f.collected += x.collected;
        f.revenue += x.revenue;
        f.inventory += x.inventory;
        f.sold_cost += x.sold_cost;
        f.stock_change += x.stock_change;
        f.transit += if (manifest) |m| m.value else x.transit;
    }
    if (cargo.len != 0) return false;
    if (!std.math.isFinite(f.operating) or !std.math.isFinite(f.inventory)) return true;
    f.status = 1;
    f.invoice = invoices.factoryBill(bills, i) orelse return true;
    f.close(r, list[0].production_cost, next[33], next[26]);
    f.scale = r.scale;
    return true;
}

test "settling manufactured stock charges spoilage, unpaid use and idle payroll only once" {
    try std.testing.expectEqual(70 * 8, @sizeOf(Firm));
    try std.testing.expectEqual(36 * 8, @sizeOf(Branch));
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
    x.close(2, null);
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
    x.close(2, null);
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
    f.hours = 40;
    f.wage = 1;
    f.robot_order = 0.5;
    f.close(&review, 2, 3, 4);
    try std.testing.expectEqual(2, f.status);
    try std.testing.expect(std.math.isNan(f.settlement_reserves));
    try std.testing.expectEqual(0, f.cash.dividend);
    try std.testing.expectEqual(0, f.reason);
    settle(&f, 0, initialReserves(&f), f.cash.advanced);
    try std.testing.expectEqual(2, f.cash.plan);
    try std.testing.expectEqual(5, f.profit);
    try std.testing.expectEqual(1, f.order);
    try std.testing.expectEqual(3, f.local);
    try std.testing.expectEqual(6, f.cash.dividend);
    try std.testing.expectEqual(38, f.cash.reserves);
    try std.testing.expectEqual(2, f.cash.disbursed);
    try std.testing.expectEqual(0.35, f.rate);
    try std.testing.expectEqual(9, f.reason);
}

test "departures consume the maker's available stock and partial arrivals release only their cost" {
    try std.testing.expectEqual(11, manifest_words);
    var x = std.mem.zeroes(Branch);
    x.prior = 8;
    x.opening = 16;
    x.shipped = 1;
    x.transit = 6;
    x.price = 4;
    x.used = 2;
    x.stock = 5;
    x.collected = 7;
    var m = std.mem.zeroes(Manifest);
    m.loaded = 3;
    m.landed = 4;
    m.paid = 4;
    m.aboard = 5;
    m.transit = 3;
    x.close(2, &m);
    try std.testing.expectEqual(4, m.carried);
    try std.testing.expectEqual(3, m.owned);
    try std.testing.expectEqual(1, m.remaining);
    try std.testing.expectEqual(19, m.receipts);
    try std.testing.expectEqual(31, x.revenue);
    try std.testing.expectEqual(7, x.collected);
    try std.testing.expectEqual(12, x.sold_cost);
    try std.testing.expectEqual(10, x.inventory);
    try std.testing.expectEqual(-12, x.stock_change);
}

test "use the repair and dock ledgers before quoting sales, leave unrelated stock alone" {
    // Header, two sites, then two equipment entries.
    var data: [46 + 2 * 57 + 8]f64 = @splat(0);
    data[44] = 2;
    const sites = upkeep.assets(&data, 2) orelse unreachable;
    sites[1].held = 7;
    sites[1].used = 3;
    data[152..160].* = .{ 1, 2, 0, 0, 0, 0, 3, 4 };
    const changes = Changes.read(&data, &.{}, 2) orelse unreachable;
    try std.testing.expectEqual(5, changes.loss(34, 2));
    try std.testing.expectEqual(8, changes.loss(24, 1));
    try std.testing.expectEqual(1, changes.loss(25, 1));
    var x = std.mem.zeroes(Branch);
    changes.apply(&x, 33, 1);
    try std.testing.expectEqual(7, x.stock);
    try std.testing.expectEqual(3, x.used);
    try std.testing.expect(Changes.read(&data, &.{}, 3) == null);
}

test "defer missed wages and suspension until actual borrowing and public grants are known" {
    var f = std.mem.zeroes(Firm);
    f.hired = 1;
    f.prior_losses = 8;
    f.prior_rate = 1;
    f.opening_cash = 3;
    f.cash.payroll = 12;
    f.operating = 39;
    f.invoice = 20;
    var r = std.mem.zeroes(policy.Review);
    r.fixed = 2;
    r.overhead = 1;
    f.close(&r, 0, 0, 0);
    try std.testing.expectEqual(-40, f.profit);
    try std.testing.expectEqual(3, f.opening_cash);
    try std.testing.expectEqual(24, initialReserves(&f));
    try std.testing.expect(std.math.isNan(f.settlement_reserves));
    var no_support = f;
    settle(&no_support, 0, initialReserves(&no_support), 0);
    try std.testing.expectEqual(-12, no_support.wage_adjustment);
    try std.testing.expectEqual(12, no_support.cash.arrears);
    try std.testing.expectEqual(0, no_support.rate);
    settle(&f, 22, initialReserves(&f) + 8, 8);
    try std.testing.expectEqual(3, f.opening_cash);
    try std.testing.expectEqual(32, f.settlement_reserves);
    try std.testing.expectEqual(22, f.cash.subsidy);
    try std.testing.expectEqual(8, f.cash.advanced);
    try std.testing.expectEqual(14, f.cash.reserves);
    try std.testing.expectEqual(12, f.cash.disbursed);
    try std.testing.expectEqual(0, f.cash.arrears);
    try std.testing.expectEqual(0.85, f.rate);
    try std.testing.expectEqual(-40, f.profit);
}
