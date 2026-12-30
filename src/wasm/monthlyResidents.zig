const std = @import("std");
const economy = @import("economy.zig");
const accounts = @import("households.zig");
const residents = @import("residents.zig");
const projects = @import("monthlyProjects.zig");
const repairs = @import("monthlyUpkeep.zig");

// The final service invoice and dividends do not exist when production
// clears. Quote both service endpoints; partial service settles on its
// actual bill. Never cap a charge against a projected savings balance.
const Group = extern struct {
    population: f64,
    essential: f64,
    optional: f64,
    order: f64,
    service: f64,
    reserve: f64,
    units: f64,
    wages: f64,
    support: f64,
    none: f64,
    full: f64,
};
const Market = extern struct {
    population: f64,
    demand: f64,
    bought: f64,
    order: f64,
    tax: f64,
    duration: f64,
    hardship: f64,
    quarter: f64,
    sales: f64,
    essential: f64,
    price: f64,
    net: f64,
    vital: f64,
    optional: f64,
    assets: f64,
    unemployment: f64,
    next_duration: f64,
    ready: f64,
    groups: [4]Group,
};
const Share = extern struct {
    population: f64,
    essential: f64,
    optional: f64,
    order: f64,
    units: f64,
    service: f64,
    reserve: f64,
    wages: f64,
    support: f64,
};
const City = extern struct {
    population: f64,
    payroll: f64,
    levy: f64,
    rate: f64,
    force: f64,
    idle: f64,
    unemployment: f64,
    wage: f64,
    seats: f64,
    extra: f64,
    limit: f64,
    infrastructure: f64,
    condition: f64,
    visitors: f64,
    interest: f64,
    existing: f64,
    rent: f64,
    price: f64,
    expectation: f64,
    ownership: f64,
    premiums: f64,
    net: f64,
    revised: f64,
    value: f64,
    trend: f64,
    vacant: f64,
    burden: f64,
    imputed: f64,
    due: f64,
    groups: [4]Share,

    fn housing(b: *City, quarter: bool) void {
        var lease = std.mem.zeroes(residents.Rental);
        lease.population = b.population;
        lease.wage = b.wage;
        lease.payroll = b.payroll;
        lease.seats = b.seats;
        lease.extra = b.extra;
        lease.limit = b.limit;
        lease.infrastructure = b.infrastructure;
        lease.condition = b.condition;
        lease.visitors = b.visitors;
        lease.rate = b.interest;
        lease.existing = b.existing;
        lease.rent = b.rent;
        lease.price = b.price;
        lease.expectation = b.expectation;
        lease.ownership = b.ownership;
        b.due = residents.quote(&lease, quarter);
        b.revised = lease.rent;
        b.value = lease.price;
        b.trend = lease.expectation;
        b.vacant = lease.vacant;
        b.burden = lease.burden;
        b.imputed = lease.imputed;
    }
};

const head = @sizeOf(Market) / 8;
const width = @sizeOf(City) / 8;

// Household closing uses the city's own unemployment, even in a pooled
// purchasing district. The later workforce review may revise it again.
pub fn hardship(data: []const f64, i: usize) ?f64 {
    if (data.len < head or (data.len - head) % width != 0 or i >= (data.len - head) / width) return null;
    const m: *const Market = @ptrCast(data.ptr);
    if (m.ready != 1) return null;
    const cities: []const City = @ptrCast(data[head..]);
    return cities[i].unemployment;
}

pub fn run(data: []f64, region: *const economy.Region, sales: f64, essential: f64, durable: f64, upkeep: []const f64, housing: []const f64, development: []const f64) bool {
    if (data.len == 0) return true;
    if (data.len < head + width or (data.len - head) % width != 0) return false;
    const m: *Market = @ptrCast(data.ptr);
    const sites: []City = @ptrCast(data[head..]);
    if (region.dock_count != @as(f64, @floatFromInt(sites.len)) or !(m.population > 0)) return false;
    if (housing.len != 0 and housing.len < 1 + 5 * sites.len) return false;
    m.sales = sales;
    m.essential = essential;
    if (durable >= 0) m.bought = durable;
    m.price = region.price[32];
    m.net = 0;
    var force: f64 = 0;
    var idle: f64 = 0;
    for (sites, 0..) |*s, i| {
        if (!(s.population > 0)) return false;
        if (upkeep.len != 0 and repairs.damage(upkeep, i) == null) return false;
        if (housing.len != 0 and housing[1 + 5 * i] > 0 and s.existing != 0)
            s.condition = housing[2 + 5 * i];
        if (projects.result(development, i)) |project| {
            if (project.works != 0) s.extra = project.seats;
        }
        s.housing(m.quarter != 0);
        const available = @max(0, s.payroll - s.levy);
        s.premiums = @min(available, s.rate * s.payroll);
        s.net = available - s.premiums;
        m.net += s.net;
        force += s.force;
        idle += s.idle;
    }
    m.unemployment = if (region.is_district == 0) sites[0].unemployment else if (force > 0) idle / force else 0;
    m.next_duration = if (m.unemployment > 0) @min(36, 1 + m.duration * @min(0.95, m.unemployment / @max(0.001, m.hardship))) else 0;
    m.vital = 0;
    m.optional = 0;
    m.assets = 0;
    var bill = std.mem.zeroes(accounts.Bill);
    bill.population = m.population;
    bill.sales = sales;
    bill.essential = essential;
    bill.durables = m.bought;
    bill.durable_order = m.order;
    bill.price = m.price;
    bill.tax = m.tax;
    bill.service_demand = m.demand;
    bill.payroll = m.net;
    for (m.groups, &bill.groups, accounts.weights) |g, *row, weight| {
        m.vital += g.essential;
        m.optional += g.optional;
        m.assets += weight * g.population;
        row.* = .{ .population = g.population, .essential = g.essential, .optional = g.optional, .durable = g.order, .service = g.service, .savings = std.math.inf(f64) };
    }
    const none = accounts.pay(bill);
    bill.sales += m.demand;
    bill.service = m.demand;
    const full = accounts.pay(bill);
    for (&m.groups, none, full) |*g, a, b| {
        g.units = a.units;
        g.wages = a.wages;
        g.support = a.support;
        g.none = a.spent;
        g.full = b.spent;
    }
    if (region.is_district != 0) {
        for (sites) |*s| {
            const people = s.population / m.population;
            const share = if (m.net > 0) @max(0, s.payroll - s.levy - s.premiums) / m.net else 0;
            for (&s.groups, m.groups) |*g, row| {
                const members = if (row.population > 0) g.population / row.population else people;
                g.essential = row.essential * people;
                g.optional = row.optional * people;
                g.order = row.order * members;
                g.units = row.units * members;
                g.service = row.service * people;
                g.reserve = row.reserve * members;
                g.wages = row.wages * share;
                g.support = row.support * share;
            }
        }
    }
    m.ready = 1;
    return true;
}

test "pooled bill reserves no deposits and returns wages and equipment to each city" {
    try std.testing.expectEqual(62, head);
    try std.testing.expectEqual(65, width);
    var d: [head + 2 * width]f64 = @splat(0);
    const m: *Market = @ptrCast(&d);
    const sites: []City = @ptrCast(d[head..]);
    var region = std.mem.zeroes(economy.Region);
    region.is_district = 1;
    region.dock_count = 2;
    region.price[32] = 3;
    m.population = 20;
    m.demand = 6;
    m.order = 4;
    m.tax = 1;
    m.quarter = 1;
    m.groups[0].population = 20;
    m.groups[0].essential = 5;
    m.groups[0].optional = 18;
    m.groups[0].order = 4;
    m.groups[0].service = 6;
    for (sites, 0..) |*s, i| {
        s.population = 10;
        s.groups[0].population = 10;
        s.force = 10;
        s.payroll = if (i == 0) 95 else 45;
        s.levy = 5;
        s.wage = 10;
        s.seats = 12;
        s.limit = 15;
        s.ownership = 0.5;
        s.infrastructure = 1;
        s.condition = 1;
        s.interest = 0.045;
        s.existing = 1;
        s.rent = 1;
        s.price = 180;
    }
    var home = [_]f64{ 1, 4, 0.75, 0, 0, 0, 4, 1, 0, 0, 0 };
    try std.testing.expect(!run(d[1..], &region, 11, 5, 2, &.{}, &home, &.{}));
    try std.testing.expect(run(&d, &region, 11, 5, 2, &.{}, &home, &.{}));
    try std.testing.expectEqual(130, m.net);
    try std.testing.expectEqual(90, sites[0].groups[0].wages);
    try std.testing.expectEqual(40, sites[1].groups[0].wages);
    try std.testing.expectEqual(2, m.groups[0].units);
    try std.testing.expectEqual(1, sites[1].groups[0].units);
    try std.testing.expectEqual(11, m.groups[0].none);
    try std.testing.expectEqual(17, m.groups[0].full);
    try std.testing.expectEqual(0, sites[0].vacant);
    try std.testing.expect(sites[1].vacant > 0);
    try std.testing.expect(sites[1].value != 180);
    try std.testing.expectEqual(sites[0].imputed, sites[0].due);
}
