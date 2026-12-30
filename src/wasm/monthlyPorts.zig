// Open a local and interplanetary order book from the same physical goods
// as the production pass. Quotes are conditional. A departure or a new loan
// can change the actual store before its first bid.
const std = @import("std");
const market = @import("market.zig");
const economy = @import("economy.zig");
const allocation = @import("siteAllocation.zig");
const upkeep = @import("monthlyUpkeep.zig");

const Goods = [40]f64;
const Header = extern struct {
    mass: Goods,
    basket: Goods,
    output_price: Goods,
    input_price: Goods,
    annual: f64,
    months: f64,
    demand: Goods,
    bid: Goods,
};
pub const Posting = extern struct {
    store: market.Store,
    quote: [4]f64,
    inputs: f64,
    grade: f64,
    quality: f64,
    output: f64,
    input: f64,
    sales: f64,
    purchases: f64,
    real: f64,
    net_annual: f64,
    gross_annual: f64,
    expense_annual: f64,
    added: f64,
    loss: f64,
    due: f64,
    ground: @import("monthlyGround.zig").Lot,

    fn account(p: *Posting, h: *const Header, i: usize) void {
        const s = &p.store;
        p.output = s.made * p.grade;
        p.input = p.inputs * p.quality;
        p.sales = s.made * s.price;
        p.purchases = p.inputs * s.price;
        p.real = p.output * h.output_price[i];
        p.net_annual = (p.real - p.input * h.input_price[i]) * h.annual;
        p.gross_annual = p.sales * h.annual;
        p.expense_annual = p.purchases * h.annual;
        p.added = (s.made - p.inputs) * s.price;
        p.loss = s.spoiled * s.price * h.annual;
        p.due = s.unpaid * s.price * h.annual;
    }
};
const Port = extern struct {
    population: f64,
    force: f64,
    maintenance: f64,
    coverage: f64,
    city: f64,
    blockade: f64,
    reference: f64,
    order: f64,
    damage: f64,
    capacity: f64,
    manual: f64,
    domestic: f64,
    foreign: f64,
    cpi: f64,
    items: [40]Posting,

    fn handling(b: *Port, volume: f64) void {
        const service = std.math.clamp((1 - b.damage) * b.maintenance, 0, 1);
        b.capacity = @min(service, 0.5 + 0.5 * b.coverage) * @max(1, volume, b.population);
        const eligible = if (b.city != 0) service < 0.05 else service == 0 and b.damage < 0.95;
        b.manual = if (b.population >= 80 and b.blockade == 0 and eligible) @min(0.05 * b.population, b.force) else 0;
        b.domestic = if (service == 0) std.math.inf(f64) else @ceil(3 / service);
        b.foreign = if (service == 0) std.math.inf(f64) else @ceil(8 / service);
    }
};

pub fn run(data: []f64, r: *const economy.Region, sites: []const f64, repairs: []const f64, next: *const Goods, grade: []const f64, robot_bid: f64) bool {
    const offset = @sizeOf(Header) / 8;
    const width = @sizeOf(Port) / 8;
    if (data.len < offset or (data.len - offset) % width != 0) return false;
    const h: *Header = @ptrCast(data.ptr);
    const ports: []Port = @ptrCast(data[offset..]);
    if (ports.len == 0 or @as(f64, @floatFromInt(ports.len)) != r.dock_count) return false;
    const local = if (r.is_district != 0) allocation.stores(sites, ports.len) orelse return false else null;
    if (grade.len < 2 or !(grade[0] >= 0 and grade[0] <= @as(f64, @floatFromInt((grade.len - 2) / 3))) or @floor(grade[0]) != grade[0]) return false;
    const end = 2 + 3 * @as(usize, @intFromFloat(grade[0]));
    for (ports, 0..) |*b, j| {
        const site = if (local) |all| &all[j] else null;
        b.damage = upkeep.damage(repairs, j) orelse return false;
        var at: usize = 2;
        var volume: f64 = 0;
        var basket: f64 = 0;
        for (&b.items, 0..) |*p, i| {
            const s = &p.store;
            s.index = @floatFromInt(i);
            s.held = if (site) |l| l.stock[i] else r.stock[i];
            s.used = if (site) |l| l.used[i] else r.used[i];
            p.inputs = if (site) |l| l.inputs[i] else r.inputs[i];
            if (i >= 5) {
                s.target = if (site) |l| l.target[i] else r.demand.target[i];
                s.made = if (site) |l| l.output[i] else r.made[i] + (if (i == 5) r.emergency_made else 0);
                s.price = next[i];
                if (r.costs.enabled[i] != 0) s.replacement = r.costs.total[i];
                if (r.made[i] > 0 or (i == 5 and r.emergency_made > 0)) s.unit = r.unit_cost[i];
                s.spoiled = (s.spoiled + r.spoiled[i]) * (if (site) |l| l.portion[i] else 1);
                if (site) |l| s.unpaid = l.unpaid[i];
            }
            s.robot = if (i == 26 and robot_bid >= 0) robot_bid else std.math.inf(f64);
            if (at < end and grade[at] == s.index) {
                p.grade = grade[at + 1];
                p.quality = grade[at + 2];
                at += 3;
            }
            var store = s.*;
            store.cargo *= h.months;
            p.quote = market.orders(store);
            p.ground = .open(store, p.quote, h.mass[i]);
            volume += h.mass[i] * s.target;
            if (h.basket[i] != 0) basket += s.price * h.basket[i] / p.quality;
            p.account(h, i);
        }
        if (at != end) return false;
        b.handling(volume);
        b.cpi = if (b.reference > 0 and basket > 0 and std.math.isFinite(basket)) basket * 100 / b.reference else 100;
    }
    if (ports.len > 1) return sharedBook(h, ports);
    return true;
}

fn sharedBook(h: *Header, ports: []const Port) bool {
    var combined: [40]market.Store = undefined;
    for (ports, 0..) |row, j| {
        if (!(row.order >= 0 and row.order < @as(f64, @floatFromInt(ports.len))) or @floor(row.order) != row.order) return false;
        const b = &ports[@intFromFloat(row.order)];
        for (5..40) |i| {
            const s = &b.items[i].store;
            const t = &combined[i];
            if (j == 0) {
                t.* = s.*;
                continue;
            }
            if (s.price != t.price) t.price = std.math.nan(f64);
            t.held += s.held;
            t.made += s.made;
            t.target += s.target;
            t.used += s.used;
            t.spoiled += s.spoiled;
            t.unpaid += s.unpaid;
            t.cargo += s.cargo;
        }
    }
    for (5..40) |i| {
        const t = &combined[i];
        t.cargo *= h.months;
        const q = market.orders(t.*);
        h.demand[i] = if (std.math.isFinite(t.price)) q[0] else std.math.nan(f64);
        h.bid[i] = q[2];
    }
    return true;
}

test "handling and product accounts use the cleared store" {
    comptime {
        std.debug.assert(@sizeOf(Posting) == 36 * 8);
        std.debug.assert(@sizeOf(Port) == (14 + 40 * 36) * 8);
    }
    var h = std.mem.zeroes(Header);
    h.output_price[28] = 8;
    h.input_price[28] = 6;
    h.annual = 12;
    var port = std.mem.zeroes(Port);
    port.city = 1;
    port.population = 150;
    port.force = 6;
    port.damage = 1;
    port.handling(40);
    try std.testing.expectEqual(6.0, port.manual);
    try std.testing.expect(std.math.isInf(port.domestic));
    var p = &port.items[28];
    p.store.price = 4;
    p.store.made = 20;
    p.inputs = 5;
    p.grade = 1.5;
    p.quality = 1.2;
    p.account(&h, 28);
    try std.testing.expectEqual(240.0, p.real);
    try std.testing.expectEqual(2448.0, p.net_annual);
    try std.testing.expectEqual(60.0, p.added);
    var r = std.mem.zeroes(economy.Region);
    try std.testing.expect(!run(&.{}, &r, &.{}, &.{}, &h.input_price, &.{}, -1));
}
