const std = @import("std");

const Office = extern struct {
    country: f64,
    body: f64,
    demand: f64,
    extra: f64,
    cpi: f64,
    need: f64,
    served: f64,
    connected: f64,
    wage: f64,
    hours: f64,
    retrofit: f64,
    expansion: f64,
    staffing: f64,
    robots: f64,
    workers: f64,
    trained: f64,
    active: f64,
    strike: f64,
    damage: f64,
    capacity: f64,
    sales: f64,
    purchases: f64,
    remote_sales: f64,
    remote_purchases: f64,
    exports: f64,
    imports: f64,
    output_volume: f64,
    input_volume: f64,
    spare: f64,
    refund: f64,
    bandwidth: f64,
};
fn size(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(max)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
fn matrix(rest: *[]f64, n: usize) ?[]const f64 {
    if (n == 0 or n > rest.len / n) return null;
    const rows = rest.*[0 .. n * n];
    rest.* = rest.*[rows.len..];
    return rows;
}
fn post(s: *Office, c: *Office, amount: f64) void {
    const volume = amount * 100 / s.cpi;
    s.sales += amount;
    c.purchases += amount;
    s.output_volume += volume;
    c.input_volume += volume;
    if (s != c) {
        s.remote_sales += amount;
        c.remote_purchases += amount;
        if (s.country != c.country) {
            s.exports += amount;
            c.imports += amount;
        }
    }
}

// Each job first uses local staff. Both endpoints are limited by actual
// network coverage. Latency consumes host time, not the buyer's budget.
pub fn clear(data: []f64) bool {
    if (data.len < 2) return false;
    var rest = data[2..];
    const countries = size(data[0], rest.len) orelse return false;
    const bodies = size(data[1], rest.len) orelse return false;
    const access = matrix(&rest, countries) orelse return false;
    const rates = matrix(&rest, bodies) orelse return false;
    if (rest.len % (@sizeOf(Office) / 8) != 0) return false;
    const sites: []Office = @ptrCast(rest);
    for (sites) |*s| {
        _ = size(s.country, countries - 1) orelse return false;
        _ = size(s.body, bodies - 1) orelse return false;
        s.sales = 0;
        s.purchases = 0;
        s.remote_sales = 0;
        s.remote_purchases = 0;
        s.exports = 0;
        s.imports = 0;
        s.output_volume = 0;
        s.input_volume = 0;
        s.refund = 0;
        s.capacity = 0;
        if (s.workers > 0) {
            const output = @max(1e-9, s.wage) * 1.29 * (s.hours / 40) * s.retrofit * (1 + s.expansion) / (s.staffing * (1 - s.robots));
            s.capacity = @min(s.workers, s.trained) * @max(1e-9, output) * s.active * (1 - s.strike) * (1 - s.damage);
        }
        if (s.demand != 0 and s.capacity != 0) post(s, s, @min(s.demand, s.capacity));
        s.bandwidth = if (s.connected != 0 and s.need != 0) @min(1, s.served / s.need) else 0;
        s.spare = (s.capacity - s.sales) * s.bandwidth;
    }
    var first: usize = 0;
    for (sites) |*c| {
        if (c.demand <= c.purchases) continue;
        var need = (c.demand - c.purchases) * c.bandwidth;
        // Only exhausted capacity may be skipped for the next client.
        while (first < sites.len and sites[first].spare <= 0) first += 1;
        for (sites[first..]) |*s| {
            if (need <= 0) break;
            if (s.spare <= 0) continue;
            const owner: usize = @intFromFloat(s.country);
            const buyer: usize = @intFromFloat(c.country);
            if (access[owner * countries + buyer] == 0) continue;
            const from: usize = @intFromFloat(s.body);
            const to: usize = @intFromFloat(c.body);
            const rate = rates[from * bodies + to];
            if (!(rate > 0 and rate <= 1)) return false;
            const used = @min(s.spare, need / rate);
            const delivered = @min(need, used * rate);
            s.spare -= used;
            need -= delivered;
            post(s, c, delivered);
        }
        c.refund = (c.demand - c.purchases) * (1 - c.extra / c.demand);
    }
    return true;
}
test "a blocked client leaves bandwidth for the next and remote jobs use host CPI" {
    var d: [2 + 4 + 4 + 3 * 31]f64 = @splat(0);
    d[0..10].* = .{ 2, 2, 1, 0, 0, 1, 1, 0.5, 0.5, 1 };
    const offices: []Office = @ptrCast(d[10..]);
    for (offices) |*s| {
        s.cpi = 100;
        s.connected = 1;
        s.need = 1;
        s.served = 1;
        s.wage = 1;
        s.hours = 40;
        s.retrofit = 1;
        s.staffing = 1;
        s.trained = 100;
        s.active = 1;
    }
    offices[0].workers = 100;
    offices[0].cpi = 200;
    offices[1].country = 1;
    offices[1].demand = 100;
    offices[1].extra = 10;
    offices[2].body = 1;
    offices[2].demand = 200;
    try std.testing.expect(clear(&d));
    try std.testing.expectEqual(90, offices[1].refund);
    try std.testing.expectEqual(64.5, offices[0].remote_sales);
    try std.testing.expectEqual(32.25, offices[2].input_volume);
    try std.testing.expect(!clear(d[0 .. d.len - 1]));
}

const biz = @import("business.zig");
const Closing = extern struct {
    demand: f64,
    sales: f64,
    remote: f64,
    clients: f64,
    losses: f64,
    expenses: f64,
    cost: f64,
    capacity: f64,
    profit: f64,
    rate: f64,
    reason: f64,
    cash: biz.Cash,
    labor: biz.Payroll,
};

// Service tickets settle after matching. Their charges and released cash
// must be visible before the office pays wages and declares a dividend.
pub fn settle(data: []f64) bool {
    if (data.len < 1 or (data.len - 1) % (@sizeOf(Closing) / 8) != 0) return false;
    const books: []Closing = @ptrCast(data[1..]);
    for (books) |*b| {
        const orders = b.demand + b.remote;
        b.expenses = data[0] * b.sales;
        b.cost = b.cash.payroll + b.expenses + b.clients;
        b.capacity = @max(0.00001, @max(orders, b.cost) * 5);
        b.profit = b.sales - b.cost;
        biz.settleCash(&b.cash, &b.labor, b.profit, b.sales, b.capacity);
        b.losses = if (b.profit < 0) b.losses + 1 else 0;
        b.rate = if (orders == 0) 0 else if (b.losses >= 3) 0.8 else 1;
        b.reason = if (orders == 0) 0 else if (b.rate < 1) 1 else if (b.sales < orders) 2 else 3;
    }
    return true;
}

test "ticket costs enter profit before the third loss reduces shifts" {
    var data: [1 + @sizeOf(Closing) / 8]f64 = @splat(0);
    data[0] = 0.1;
    const b: *Closing = @ptrCast(&data[1]);
    b.demand = 10;
    b.sales = 10;
    b.clients = 2;
    b.losses = 2;
    b.cash.payroll = 8;
    try std.testing.expect(settle(&data));
    try std.testing.expectEqual(-1, b.profit);
    try std.testing.expectEqual(55, b.capacity);
    try std.testing.expectEqual(0.8, b.rate);
    try std.testing.expectEqual(1, b.reason);
    try std.testing.expect(!settle(data[0 .. data.len - 1]));
}
