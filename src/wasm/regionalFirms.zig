const std = @import("std");
fn take(comptime T: type, rest: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(rest.len / width)) and n == @floor(n))) return null;
    const words = @as(usize, @intFromFloat(n)) * width;
    const rows: []T = @ptrCast(rest.*[0..words]);
    rest.* = rest.*[words..];
    return rows;
}

const Employment = extern struct { population: f64, force: f64, employed: f64, unemployed: f64, payroll: f64, tax: f64, reference: f64 };
const Balance = extern struct {
    weight: f64,
    profit: f64,
    rate: f64,
    losses: f64,
    // Cash, customer funds, merchant dues, sales, cost, capacity, payroll,
    // earnings, opening sales, turnover, workers, idle, vacancies, training.
    amounts: [14]f64,
    hours: f64,
    capital: f64,
    original: f64,
    expansion: f64,
    delinquent: f64,
    // Arrears, additional capital, float, advances, pit units and value,
    // robot units and value.
    assets: [8]f64,
    robot_share: f64,
};

// Consolidate a district's open firms in register order. Write the combined
// result to each first row, preserving all individual normalized weights.
pub fn pool(data: []f64) bool {
    if (data.len < 9) return false;
    var rest = data[9..];
    const labor = take(Employment, &rest, data[0]) orelse return false;
    @memset(data[2..9], 0);
    for (labor) |l| {
        data[2] += l.force;
        data[3] += l.employed;
        data[4] += l.unemployed;
        data[5] += l.payroll;
        data[6] += l.tax;
        data[7] += l.reference * l.population / data[1];
    }
    if (data[2] != 0) data[8] = data[4] / data[2];
    while (rest.len > 0) {
        const count = rest[0];
        rest = rest[1..];
        const rows = take(Balance, &rest, count) orelse return false;
        if (rows.len == 0) return false;
        var total: f64 = 0;
        for (rows) |r| total += r.weight;
        var all = std.mem.zeroes(Balance);
        all.losses = rows[0].losses;
        var full = true;
        for (rows) |*r| {
            r.weight = if (total > 0) r.weight / total else 1 / count;
            all.profit += r.profit;
            all.rate += r.rate * r.weight;
            if (r.rate != 1) full = false;
            all.losses = @min(all.losses, r.losses);
            for (&all.amounts, r.amounts, 0..) |*a, value, k| a.* += if (k == 11) r.amounts[10] * value else value;
            all.hours += r.hours * r.weight;
            all.capital += r.capital;
            all.original += r.original;
            all.expansion += r.expansion * r.weight;
            all.delinquent = @max(all.delinquent, r.delinquent);
            for (&all.assets, r.assets) |*a, value| a.* += value;
            all.robot_share += r.robot_share * r.weight;
        }
        if (full) all.rate = 1;
        all.weight = rows[0].weight;
        if (all.amounts[10] != 0) all.amounts[11] /= all.amounts[10];
        rows[0] = all;
    }
    return true;
}

const Site = extern struct { payroll: f64, tax: f64, workers: f64, rate: f64, subsidy: f64, changed: f64, headcount: f64 };
pub const Firm = extern struct { count: f64, mode: f64, paid: f64, due: f64, reserves: f64, arrears: f64, revenue: f64, cost: f64, capacity: f64, earnings: f64, turnover: f64, raised: f64, subsidy: f64 };
pub const Branch = extern struct { weight: f64, reserves: f64, payroll: f64, arrears: f64, revenue: f64, workers: f64, site: f64, paid: f64, cost: f64, profit: f64, capacity: f64, earnings: f64, turnover: f64, raised: f64, subsidy: f64 };

// The monthly forecast and the live posting share the exact order of
// wage recovery, allocation of pooled expense and capacity-based claims.
pub fn payroll(f: Firm, r: anytype, extra: f64, repaid: f64, prior: f64) struct { unpaid: f64, recovery: f64 } {
    const unpaid = if (f.due != 0) extra * (r.payroll / f.due) else 0;
    const recovery = if (prior != 0) repaid * (r.arrears / prior) else 0;
    r.paid = r.payroll - unpaid + recovery;
    r.arrears = if (f.due != 0) @max(0, r.arrears - recovery + unpaid) else if (prior != 0) (r.arrears / prior) * f.arrears else 0;
    r.reserves = f.reserves * r.weight;
    r.cost = f.cost * (if (f.revenue != 0) r.revenue / f.revenue else r.weight);
    r.profit = r.revenue - r.cost;
    return .{ .unpaid = unpaid, .recovery = recovery };
}

pub fn claims(f: Firm, r: anytype) void {
    r.capacity = f.capacity * r.weight;
    r.earnings = f.earnings * r.weight;
    r.turnover = f.turnover * r.weight;
    r.raised = f.raised * r.weight;
    r.subsidy = f.subsidy * r.weight;
}

// Local firms keep operating income. Employers with separate payrolls
// share only the change in cash, never another workplace's wage arrears.
pub fn post(data: []f64) bool {
    if (data.len < 4 or !(data[1] > 0)) return false;
    var rest = data[4..];
    const deposits = take([2]f64, &rest, data[3]) orelse return false;
    const population = take([2]f64, &rest, data[0]) orelse return false;
    for (population) |*site| {
        const share = site[0] / data[1];
        site[1] += data[2] * share;
        if (rest.len < deposits.len) return false;
        for (deposits, rest[0..deposits.len]) |pair, *balance| {
            const recovered = pair[1] - pair[0];
            if (recovered > 0) balance.* += recovered * share;
        }
        rest = rest[deposits.len..];
    }
    const sites = take(Site, &rest, data[0]) orelse return false;
    while (rest.len > 0) {
        const f = (take(Firm, &rest, 1) orelse return false)[0];
        const rows = take(Branch, &rest, f.count) orelse return false;
        const repaid = @max(0, f.paid - f.due);
        const extra = @max(0, f.due - f.paid);
        var cash: f64 = 0;
        var prior: f64 = 0;
        for (rows) |r| {
            cash += r.reserves;
            if (repaid != 0 or f.due == 0) prior += r.arrears;
        }
        for (rows) |*r| {
            if (f.mode == 2) {
                if (cash > 0 and cash != f.reserves) r.reserves *= f.reserves / cash;
                continue;
            }
            if (!(r.site >= 0 and r.site < data[0] and @floor(r.site) == r.site)) return false;
            const s = &sites[@intFromFloat(r.site)];
            if (f.mode == 1) {
                if (cash > f.reserves) r.reserves *= f.reserves / cash else if (cash != f.reserves) r.reserves += (f.reserves - cash) * r.weight;
            } else {
                const wages = payroll(f, r, extra, repaid, prior);
                const unpaid = wages.unpaid;
                const recovery = wages.recovery;
                if (unpaid != 0 or recovery != 0) {
                    s.changed = 1;
                    s.payroll = @max(0, s.payroll - unpaid + recovery);
                    s.tax = s.payroll * s.rate;
                    if (r.payroll != 0 and unpaid == r.payroll) {
                        s.headcount = 1;
                        s.workers = @max(0, s.workers - r.workers);
                    }
                }
            }
            claims(f, r);
            s.subsidy += r.subsidy;
        }
    }
    return true;
}

test "pooled employers weight equipment by capacity but strikes by workers" {
    var d: [74]f64 = @splat(0);
    d[9] = 2;
    d[10] = 3;
    d[42] = 1;
    d[12] = 1;
    d[44] = 0.6;
    d[24] = 5;
    d[25] = 1;
    d[56] = 5;
    try std.testing.expect(pool(&d));
    try std.testing.expectEqual(0.75, d[10]);
    try std.testing.expectEqual(0.9, d[12]);
    try std.testing.expectEqual(0.5, d[25]);
    try std.testing.expect(!pool(d[0..73]));
}

test "missed payroll stays at the affected site" {
    var d: [44]f64 = @splat(0);
    d[0..9].* = .{ 1, 100, 20, 1, 1, 21, 25, 1, 3 };
    d[9..13].* = .{ 20, 4, 10, 0.2 };
    d[16..20].* = .{ 1, 0, 0, 10 };
    d[29..35].* = .{ 1, 0, 10, 0, 4, 3 };
    try std.testing.expect(post(&d));
    try std.testing.expectEqualSlices(f64, &.{ 6, 8, 10, 2, 7 }, d[7..12]);
    try std.testing.expectEqual(10, d[32]);
}

// Invoice entries and liquid branch balances are both additive, but are
// kept in separate rows: only the latter are available for new financing.
pub fn bills(data: []f64) bool {
    if (data.len < 1) return false;
    var rest = data[1..];
    const totals = take(f64, &rest, data[0]) orelse return false;
    @memset(totals, 0);
    if (rest.len % 2 != 0) return false;
    while (rest.len > 0) {
        if (!(rest[0] >= 0 and rest[0] < data[0] and @floor(rest[0]) == rest[0])) return false;
        totals[@intFromFloat(rest[0])] += rest[1];
        rest = rest[2..];
    }
    return true;
}
test "maintenance costs do not enter free branch cash" {
    var d = [_]f64{ 2, 0, 0, 0, 5, 1, 10, 1, 20 };
    try std.testing.expect(bills(&d));
    try std.testing.expectEqualSlices(f64, &.{ 5, 30 }, d[1..3]);
    try std.testing.expect(!bills(d[0..8]));
}
