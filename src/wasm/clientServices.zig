const std = @import("std");
const dt = @as(f64, 30) / 365.2425;
fn count(v: f64, max: usize) ?usize {
    if (v >= 0 and @floor(v) == v and v <= @as(f64, @floatFromInt(max))) return @intFromFloat(v);
    return null;
}

const Reservation = extern struct {
    shops: f64,
    reference: f64,
    ai: f64,
    remote: f64,
    data: f64,
    finance: f64,
    research: f64,
    office: f64,
    software: f64,
    telemetry: f64,
    orders: f64,
    diagnostics: f64,
};
const Buyer = extern struct {
    eligible: f64,
    workers: f64,
    payroll: f64,
    level: f64,
    sales: f64,
    machines: f64,
    digital: f64,
    structure: f64,
    transport: f64,
    tools: f64,
    advanced: f64,
    float: f64,
    debt: f64,
    reserves: f64,
    arrears: f64,
    funds: f64,
    due: f64,
    telemetry: f64,
    it: f64,
    research: f64,
    finance: f64,
    office: f64,
};
// The first five columns become a ticket retained until providers close.
// All subscriptions share one cash envelope, net of protected balances.
pub fn reserve(data: []f64) bool {
    const header = @sizeOf(Reservation) / 8;
    const width = @sizeOf(Buyer) / 8;
    var rest = data;
    while (rest.len > 0) {
        if (rest.len < header) return false;
        const book: *Reservation = @ptrCast(rest.ptr);
        rest = rest[header..];
        const n = count(book.shops, rest.len / width) orelse return false;
        const firms: []Buyer = @ptrCast(rest[0 .. n * width]);
        rest = rest[n * width ..];
        const scale = 1 + 0.1 * book.ai;
        for (firms) |*x| {
            if (x.eligible == 0) continue;
            const pay = @max(0, x.payroll);
            const sales = @max(0, x.sales);
            const equipment = x.machines + x.digital;
            const assets = equipment + x.structure + x.transport;
            const software = if (x.it != 0) pay * 0.003 * x.tools + x.digital * 0.012 * dt else 0;
            const telemetry = if (book.remote != 0 and x.telemetry != 0) pay * 0.015 * @min(1, x.tools / 2) else 0;
            const it = if (x.it != 0) pay * (0.015 + 0.005 * x.level) + software + telemetry else 0;
            const license = if (x.research != 0) @min(sales * 0.01, (pay * 0.003 + equipment * 0.0005) * @max(0, x.tools - 1)) else 0;
            const committed = @max(x.advanced, x.float);
            const bank = if (x.finance != 0) sales * (0.004 + 0.002 * x.tools) + (assets * 0.006 + x.debt * 0.012 + committed * 0.03) * dt else 0;
            const office = if (x.office != 0) (x.workers * book.reference * 0.012 + 0.0015 * sales) / scale else 0;
            const need = it + bank + office + license;
            x.eligible = 0;
            if (!(need > 0)) continue;
            const free = @max(0, x.reserves - pay - x.arrears - x.funds - x.due - committed);
            const share = @min(1, free / need);
            const ticket: *[5]f64 = @ptrCast(x);
            ticket.* = .{ need, it * share, license * share, bank * share, office * share };
            x.reserves -= need * share;
            book.data += ticket[1];
            book.research += ticket[2];
            book.finance += ticket[3];
            book.office += ticket[4];
            book.software += software * share;
            book.orders = 1;
            if (telemetry != 0) {
                book.telemetry += telemetry * share;
                book.diagnostics = 1;
            }
        }
    }
    return true;
}

const Ticket = extern struct {
    need: f64,
    data: f64,
    research: f64,
    finance: f64,
    office: f64,
    reserves: f64,
    profit: f64,
    cost: f64,
    trend: f64,
    deferred: f64,
    coverage: f64,
};
fn ratio(budget: f64, bought: f64) f64 {
    return if (budget != 0) @min(1, bought / budget) else 0;
}
pub fn settle(data: []f64) bool {
    if (data.len == 0) return false;
    var rest = data[1..];
    const width = @sizeOf(Ticket) / 8;
    while (rest.len > 0) {
        if (rest.len < 13) return false;
        const b = rest[0..13];
        rest = rest[13..];
        const n = count(b[0], rest.len / width) orelse return false;
        const tickets: []Ticket = @ptrCast(rest[0 .. width * n]);
        rest = rest[width * n ..];
        const it = ratio(b[1], b[2]);
        const bank = ratio(b[3], b[4]);
        const research = ratio(b[5], b[6]);
        const office = ratio(b[7], b[8]);
        b[11] = b[9] * it;
        b[12] = b[10] * it;
        for (tickets) |*t| {
            if (!(t.need > 0)) continue;
            const paid = research * t.research + it * t.data + bank * t.finance + office * t.office;
            t.reserves += @max(0, t.data + t.finance + t.research + t.office - paid);
            t.coverage = @min(1, paid / t.need);
            t.need = paid;
            if (t.deferred != 0) {
                // Their full invoice enters net income later this month.
                t.reserves += paid;
                continue;
            }
            if (paid > 0) {
                t.reserves += @max(0, t.profit) * data[0] - @max(0, t.profit - paid) * data[0];
                t.trend -= 0.15 * paid;
            }
            t.cost += paid;
            t.profit -= paid;
        }
    }
    return true;
}

const Channel = extern struct {
    price: f64,
    quality: f64,
    capacity: f64,
    served: f64,
    remote_out: f64,
    budget: f64,
    bought: f64,
    sales: f64,
    supplied: f64,
    received: f64,
    foreign_sales: f64,
    exports: f64,
    imports: f64,
    inquiries: f64,
    fn cost(m: Channel) f64 {
        return m.price / m.quality;
    }
    fn free(m: Channel) f64 {
        return m.capacity - m.served - m.remote_out;
    }
};
const Port = extern struct {
    owner: f64,
    body: f64,
    rank: f64,
    crew: f64,
    served: f64,
    need: f64,
    science: f64,
    channels: [3]Channel,
    fn available(b: *const Port, k: usize) f64 {
        if (k != 2) return std.math.inf(f64);
        const m = b.channels[k];
        return @max(0, b.science - m.sales) / m.price;
    }
};
const Market = struct {
    sites: []Port,
    channel: usize,
    owners: usize,
    bodies: usize,
    access: []const f64,
    rates: []const f64,
    fn less(m: Market, a: usize, b: usize) bool {
        const x = m.sites[a];
        const y = m.sites[b];
        const delta = x.channels[m.channel].cost() - y.channels[m.channel].cost();
        if (delta < 0) return true;
        if (delta > 0) return false;
        return x.rank < y.rank;
    }
    fn allowed(m: Market, a: *const Port, b: *const Port) bool {
        return m.access[@as(usize, @intFromFloat(a.owner)) * m.owners + @as(usize, @intFromFloat(b.owner))] != 0;
    }
    fn rate(m: Market, a: *const Port, b: *const Port) f64 {
        const direct = m.rates[@as(usize, @intFromFloat(a.body)) * m.bodies + @as(usize, @intFromFloat(b.body))];
        if (m.channel != 0 or direct >= 1) return direct;
        const batch = 1 + @min(1, (a.crew + b.crew) / 50);
        return direct * batch / (1 + direct * (batch - 1));
    }
    fn clear(m: Market, order: []usize) void {
        const k = m.channel;
        var n: usize = 0;
        for (m.sites, 0..) |*b, i| {
            const c = b.channels[k];
            if (c.price > 0 and b.available(k) > 0 and (c.capacity > 0 or c.sales > 0)) {
                order[n] = i;
                n += 1;
            }
        }
        const hosts = order[0..n];
        std.mem.sort(usize, hosts, m, less);
        for ([_]bool{ false, true }) |foreign| {
            for (m.sites, 0..) |*b, j| {
                const buyer = &b.channels[k];
                if (!(buyer.price > 0)) continue;
                var budget = (buyer.budget - buyer.bought) * @min(1, b.served / @max(1, b.need));
                if (budget <= 1e-6) continue;
                const limit = buyer.cost();
                var prospect: ?*Channel = null;
                for (hosts) |i| {
                    const h = &m.sites[i];
                    if (i == j or (h.owner != b.owner) != foreign) continue;
                    const seller = &h.channels[k];
                    if (seller.cost() > limit or budget <= 1e-6) break;
                    if (foreign and !m.allowed(h, b)) continue;
                    // An exhausted supplier may still attract an inquiry;
                    // an exhausted research licence may not.
                    const licensed = h.available(k);
                    if (foreign and prospect == null and licensed > 0) prospect = seller;
                    const free = seller.free();
                    if (free <= 0) continue;
                    const speed = m.rate(h, b);
                    const units = @min(free * speed, budget / seller.price, licensed);
                    const amount = units * seller.price;
                    const volume = units * seller.quality;
                    seller.sales += amount;
                    seller.supplied += volume;
                    seller.capacity = @max(0, seller.capacity - units / speed);
                    buyer.bought += amount;
                    buyer.received += volume;
                    if (foreign) {
                        add(&seller.foreign_sales, amount);
                        add(&seller.exports, amount);
                        add(&buyer.imports, amount);
                    }
                    budget -= amount;
                }
                if (prospect) |seller| if (budget > 1e-6) add(&seller.inquiries, budget);
            }
        }
    }
};
fn add(field: *f64, amount: f64) void {
    field.* = if (std.math.isNan(field.*)) amount else field.* + amount;
}
pub fn remote(data: []f64) bool {
    if (data.len < 3) return false;
    const width = @sizeOf(Port) / 8;
    var rest = data[3..];
    const n = count(data[0], rest.len / (width + 1)) orelse return false;
    const owners = count(data[1], n) orelse return false;
    const bodies = count(data[2], n) orelse return false;
    if (n == 0) return rest.len == 0;
    if (owners == 0 or bodies == 0 or owners > rest.len / owners) return false;
    const access = rest[0 .. owners * owners];
    rest = rest[access.len..];
    if (bodies > rest.len / bodies) return false;
    const rates = rest[0 .. bodies * bodies];
    rest = rest[rates.len..];
    if (rest.len != n * (width + 1)) return false;
    const sites: []Port = @ptrCast(rest[0 .. width * n]);
    const order: []usize = @ptrCast(rest[width * n ..]);
    for (sites) |*b| {
        _ = count(b.owner, owners - 1) orelse return false;
        _ = count(b.body, bodies - 1) orelse return false;
    }
    for (0..3) |k| {
        const market: Market = .{ .sites = sites, .channel = k, .owners = owners, .bodies = bodies, .access = access, .rates = rates };
        market.clear(order);
    }
    return true;
}
test "reservation never spends arrears or protected deposits" {
    var data: [34]f64 = @splat(0);
    data[0] = 1;
    const buyer: *Buyer = @ptrCast(&data[12]);
    buyer.eligible = 1;
    buyer.workers = 1;
    buyer.payroll = 100;
    buyer.sales = 10000;
    buyer.reserves = 120;
    buyer.arrears = 10;
    buyer.finance = 1;
    try std.testing.expect(reserve(&data));
    try std.testing.expectEqual(110, buyer.reserves);
    try std.testing.expectEqual(10, data[5]);
    try std.testing.expect(!reserve(data[0..33]));
}
test "release the full invoice for deferred sellers and reverse excess profit tax for other firms" {
    var data: [36]f64 = @splat(0);
    data[0] = 0.2;
    data[1] = 2;
    data[2] = 10;
    data[3] = 5;
    for ([_]usize{ 14, 25 }) |i| {
        data[i] = 10;
        data[i + 1] = 10;
        data[i + 6] = 3;
    }
    data[34] = 1;
    try std.testing.expect(settle(&data));
    try std.testing.expectEqual(5.6, data[19]);
    try std.testing.expectEqual(-2, data[20]);
    try std.testing.expectEqual(10, data[30]);
    try std.testing.expectEqual(3, data[31]);
}
test "sold-out exporter receives a single inquiry for unfilled demand" {
    var data: [108]f64 = @splat(0);
    data[0..8].* = .{ 2, 2, 1, 0, 1, 1, 0, 1 };
    const ports: []Port = @ptrCast(data[8..106]);
    for (ports, 0..) |*b, i| {
        b.owner = @floatFromInt(i);
        b.served = 1;
        b.need = 1;
        b.channels[1].price = 1;
        b.channels[1].quality = 1;
    }
    const seller = &ports[0].channels[1];
    seller.price = 2;
    seller.quality = 3;
    seller.capacity = 5;
    ports[1].channels[1].budget = 50;
    try std.testing.expect(remote(&data));
    try std.testing.expectEqual(40, seller.inquiries);
    try std.testing.expectEqual(10, seller.foreign_sales);
    try std.testing.expectEqual(15, ports[1].channels[1].received);
}
