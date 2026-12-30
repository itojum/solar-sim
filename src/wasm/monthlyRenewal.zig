const std = @import("std");

// Monthly scratch only. Indices are local to the current market. The TS
// host keeps the identities and posts completed balances before robot loans.
const Site = extern struct {
    stock: f64,
    legacy: f64,
    industry: f64,
    touched: f64,
};

const Shop = extern struct {
    owner: f64,
    weight: f64,
    cash: f64,
    pooled_cash: f64,
    original: f64,
    base: f64,
    payroll: f64,
    revenue: f64,
    cost: f64,
    expansion: f64,
    pit_units: f64,
    pit_value: f64,
    structure: f64,
    machines: f64,
    digital: f64,
    transport: f64,
    action: f64, // -1 closed, 0 untouched, 1 repair, 2 installation

    fn equip(x: *Shop, amount: f64) void {
        x.structure += amount * 0.3;
        x.machines += amount * 0.45;
        x.digital += amount * 0.1;
        x.transport += amount * 0.15;
    }

    fn replace(x: *Shop, site: *Site, amount: f64, extension: f64) void {
        if (!(amount > 0) or x.action < 0) return;
        if (x.original < 0) {
            const opening = 18 * @max(x.payroll, x.revenue, x.cost);
            if (opening > 0) {
                x.original = opening;
                x.base = opening;
            }
        }
        const original = @max(0, x.original);
        const repair = @min(amount, @max(0, original - x.base));
        x.base += repair;
        site.legacy += repair;
        site.touched = 1;
        x.action = @max(x.action, 1);
        const net = amount - repair;
        if (net <= 0) return;
        // An unpooled pit is opening equipment. It contributes capacity
        // before this purchase but never raises stock or pending investment.
        const lines = @min(extension, net / @max(1, original)) / (1 + x.expansion);
        if (x.pit_value != 0) {
            x.equip(x.pit_value);
            x.pit_value = 0;
        }
        x.equip(net);
        x.expansion += lines;
        site.stock += net;
        x.action = 2;
    }
};

const Ticket = extern struct {
    first: f64,
    branches: f64,
    kind: f64,
    bid: f64,
};

fn index(value: f64, end: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(end))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}

fn take(comptime T: type, data: *[]f64, count: f64) ?[]T {
    const stride = @sizeOf(T) / @sizeOf(f64);
    const n = index(count, data.len / stride + 1) orelse return null;
    const result: []T = @ptrCast(data.*[0 .. n * stride]);
    data.* = data.*[n * stride ..];
    return result;
}

const Robot = extern struct {
    first: f64,
    branches: f64,
    units: f64,
    loan_ratio: f64,
    cost: f64,
    requested: f64,
    opening: f64,
};
const Cells = extern struct {
    opening: f64,
    units: f64,
    value: f64,
};

// Loan applications commit later in regional order. Keep opening cash for
// each borrower in case the actual grant falls short of the original quote.
fn deliverRobots(remaining: *[]f64, sites: []Site, shops: []Shop, price: f64, filled: f64, paid: *f64) bool {
    while (remaining.len != 0) {
        const ticket = &(take(Robot, remaining, 1) orelse return false)[0];
        const first = index(ticket.first, shops.len) orelse return false;
        const count = index(ticket.branches, shops.len - first + 1) orelse return false;
        const n = @max(1, count);
        const group = shops[first .. first + n];
        const cells = take(Cells, remaining, @floatFromInt(n)) orelse return false;
        if (!(ticket.units >= 0 and ticket.loan_ratio >= 0 and ticket.loan_ratio <= 1)) return false;
        const units = ticket.units * filled;
        const cost = units * price;
        const loan = cost * ticket.loan_ratio;
        paid.* += cost;
        ticket.cost = cost;
        ticket.requested = loan;

        var left: f64 = 1;
        if (count == 0) {
            ticket.opening = group[0].cash;
        } else {
            ticket.opening = group[0].pooled_cash;
            group[0].pooled_cash += loan - cost;
            var available: f64 = 0;
            for (group) |x| available += x.cash;
            if (available > 0 and cost != loan) left = @max(0, 1 - (cost - loan) / available);
        }
        for (group, cells) |*x, *cell| {
            cell.opening = x.cash;
            if (count == 0) x.cash += loan - cost else x.cash *= left;
            const installed = units * x.weight;
            const value = cost * x.weight;
            if (installed > 0) {
                cell.units += installed;
                cell.value += value;
            }
            const site = &sites[@intFromFloat(x.owner)];
            site.legacy += value;
            site.touched = 1;
            if (!std.math.isFinite(cell.units) or !std.math.isFinite(cell.value)) return false;
        }
    }
    return true;
}

pub fn run(data: []f64, factory: f64, network: f64, routine: f64, robot_fill: f64) bool {
    if (data.len < 6) return false;
    var remaining = data[6..];
    const sites = take(Site, &remaining, data[0]) orelse return false;
    const shops = take(Shop, &remaining, data[1]) orelse return false;
    const extension = data[2];
    if (!(extension > 0)) return false;
    const tickets = take(Ticket, &remaining, data[5]) orelse return false;
    for (shops) |*x| {
        const owner = index(x.owner, sites.len) orelse return false;
        if (x.pit_units != 0) x.expansion += x.pit_units / @max(0.02, sites[owner].industry);
    }

    var paid: f64 = 0;
    for (tickets) |ticket| {
        const first = index(ticket.first, shops.len) orelse return false;
        const count = index(ticket.branches, shops.len - first + 1) orelse return false;
        const kind = index(ticket.kind, 3) orelse return false;
        const cost = switch (kind) {
            0 => ticket.bid * factory,
            1 => network,
            else => ticket.bid * routine,
        };
        paid += cost;
        const buyer = &shops[first];
        if (count == 0) {
            buyer.cash -= cost;
            buyer.replace(&sites[@intFromFloat(buyer.owner)], cost, extension);
            continue;
        }

        // Actual cash pays in proportion to reserves. Equipment is assigned
        // by production capacity even for a single remaining branch.
        buyer.pooled_cash -= cost;
        if (cost == 0) continue;
        const group = shops[first .. first + count];
        var available: f64 = 0;
        for (group) |x| available += x.cash;
        const left = if (available > 0) @max(0, 1 - cost / available) else 1;
        for (group) |*x| {
            x.cash *= left;
            x.replace(&sites[@intFromFloat(x.owner)], cost * x.weight, extension);
        }
    }
    if (!deliverRobots(&remaining, sites, shops, data[4], robot_fill, &paid)) return false;
    if (!std.math.isFinite(paid)) return false;
    for (shops) |x| {
        if (!std.math.isFinite(x.cash) or !std.math.isFinite(x.expansion) or
            !std.math.isFinite(x.pooled_cash) or !std.math.isFinite(x.base)) return false;
    }
    data[3] = paid;
    return true;
}

test "successive orders repair first, pool a pit once and expand against the restored plant" {
    var data = [_]f64{ 1, 1, 0.05, 0, 0, 2 } ++
        [_]f64{ 4, 96, 10, 0 } ++
        [_]f64{ 0, 1, 50, 0, 100, 96, 0, 0, 0, 0, 5, 2, 0, 0, 0, 0, 0 } ++
        [_]f64{ 0, 0, 0, 10, 0, 0, 2, 20 };
    try std.testing.expect(run(&data, 0.5, 0, 0.25, 0));
    try std.testing.expectEqual(10, data[3]);
    try std.testing.expectEqual(10, data[6]);
    try std.testing.expectEqual(100, data[7]);
    try std.testing.expectEqual(40, data[12]);
    const first = 0.5 + 0.01 / 1.5;
    try std.testing.expectApproxEqAbs(first + 0.05 / (1 + first), data[19], 1e-15);
    try std.testing.expectApproxEqAbs(8 * 0.45, data[23], 1e-15);
}

test "reject out-of-range branch spans and partial renewal tickets" {
    var data: [6 + 4 + 17 + 4]f64 = @splat(0);
    data[0] = 1;
    data[1] = 1;
    data[2] = 0.05;
    data[5] = 1;
    data[28] = 2;
    try std.testing.expect(!run(&data, 1, 0, 0, 0));
    try std.testing.expect(!run(data[0..30], 1, 0, 0, 0));
    data[28] = 0;
    data[8] = std.math.nan(f64);
    data[10] = std.math.nan(f64);
    try std.testing.expect(!run(&data, 1, 0, 0, 0));
}

test "partial delivery charges only the delivered cells and keeps loan correction inputs" {
    var data = [_]f64{ 1, 1, 0.05, 0, 4, 0 } ++
        [_]f64{ 4, 96, 10, 0 } ++
        [_]f64{ 0, 1, 50, 0, 100, 96, 0, 0, 0, 0, 5, 2, 0, 0, 0, 0, 0 } ++
        [_]f64{ 0, 0, 8, 0.25, 0, 0, 0, 0, 1, 7 };
    try std.testing.expect(!run(data[0..36], 0, 0, 0, 0.5));
    try std.testing.expect(run(&data, 0, 0, 0, 0.5));
    try std.testing.expectEqual(16, data[3]);
    try std.testing.expectEqual(112, data[7]);
    try std.testing.expectEqual(38, data[12]);
    try std.testing.expectEqualSlices(f64, &.{ 16, 4, 50, 50, 5, 23 }, data[31..]);
}
