const std = @import("std");
const economy = @import("economy.zig");
const census = @import("demography.zig");
const allocation = @import("siteAllocation.zig");
const repairs = @import("monthlyUpkeep.zig");
const households = @import("monthlyResidents.zig");

const Visit = extern struct {
    need: f64,
    orders: f64,
    price: f64,
    staff: f64,
    output: f64,
    capacity: f64,
    served: f64,
    waiting: f64,
    sales: f64,
    payouts: f64,
    tools: f64,
    procedures: f64,
    maintenance: f64,
    productivity: f64,
    labor: f64,
    spillover: f64,
    complexity: f64,
    extension_index: f64,
    opening: f64,

    fn volume(v: *Visit, damage: f64, renewal: []const f64) bool {
        if (v.complexity == 0) return true; // Closed provider
        var expansion = v.opening;
        const idx = v.extension_index;
        if (idx != -1) {
            if (!(idx >= 0 and @floor(idx) == idx and idx < @as(f64, @floatFromInt(renewal.len)))) return false;
            expansion = renewal[@intFromFloat(idx)];
        }
        const capacity = 1 + v.procedures * v.tools * (1 - damage) * v.maintenance;
        const visits = capacity * v.tools * v.productivity * (v.labor * (1 + expansion) * v.spillover) / v.complexity;
        v.output = @max(1e-9, v.price * visits);
        return true;
    }

    fn access(v: *const Visit) f64 {
        return if (v.need > 0) @min(1, v.served / v.need) else 1;
    }
};

const Site = extern struct {
    state: f64,
    budget: f64,
    guarantee: f64,
    exposure: f64,
    gravity: f64,
    employed: f64,
    senior: f64,
    years_ready: f64,
    mature: f64,
    young: f64,
    flows: [6]f64,
    visits: [3]Visit,
    person: census.Population,
    years: [21]f64,
    table: [30]f64,
    aged: [47]f64,
    trend: f64,
    force: f64,

    // Clinics, nursing and childcare precede all network and commercial
    // services. An insured appointment counts once against the private bill.
    fn schedule(s: *Site) void {
        var sales: f64 = 0;
        var payouts: f64 = 0;
        for (&s.visits, 0..) |*v, i| {
            v.capacity = v.staff * v.output * (1 - s.person.damage) / v.price;
            const insured = if (i == 0) v.need * s.guarantee else 0;
            v.served = @min(v.orders, v.capacity, insured + @max(0, s.budget - sales + payouts) / v.price);
            v.waiting = @max(0, v.need - v.served);
            if (insured > 0) payouts = @min(insured, v.served) * v.price;
            sales += v.served * v.price;
            v.sales = sales;
            v.payouts = payouts;
        }
        s.person.clinic = s.visits[0].access();
        s.person.nursing = s.visits[1].access();
        s.person.childcare = s.visits[2].access();
    }

    fn assess(s: *Site) void {
        const x = &s.person;
        if (x.colony != 0) x.attrition = s.exposure + x.damage * 0.024 + s.gravity;
        // Recruitment used last month's services. refresh reconciles the
        // workforce again after the actual nursery and nursing visits.
        const rate = @import("migrationSkills.zig").participation(x.city != 0, s.trend != 0, s.young, x.adult, s.mature, x.elder, s.senior, x.childcare, x.nursing);
        s.force = @floor(x.population * rate);
        s.employed = @min(s.employed, s.force);
        x.unemployment = if (s.force > 0) (s.force - s.employed) / s.force else 0;
        s.table = census.plan(x.*);
        if (s.years_ready == 0) return;
        // The TS post checks migration, actual employment, all hazards and
        // the accrued rights again before touching the census or pensions.
        var month = std.mem.zeroes(census.Month);
        month.ages = x.ages;
        month.hazards = s.table[0..21].*;
        month.years = s.years;
        month.shares = .{ s.young, x.adult, s.mature, x.elder };
        month.population = x.population;
        month.station = x.station;
        month.employed = s.employed;
        month.senior = s.senior;
        month.flows = s.flows;
        s.aged = census.close(month)[0..47].*;
    }
};

const width = @sizeOf(Site) / 8;

pub fn run(data: []f64, region: *const economy.Region, sites: []const f64, upkeep: []const f64, residents: []const f64, renewal: []const f64) bool {
    if (data.len == 0) return true;
    if (data.len % width != 0) return false;
    const rows: []Site = @ptrCast(data);
    if (@as(f64, @floatFromInt(rows.len)) != region.dock_count) return false;
    const local = if (region.is_district != 0) allocation.stores(sites, rows.len) orelse return false else null;
    for (rows, 0..) |*s, i| {
        if (s.state == 0) continue;
        if (s.state != 1 or !(s.person.population > 0)) return false;
        const x = &s.person;
        x.damage = repairs.damage(upkeep, i) orelse return false;
        const target = if (local) |stores| stores[i].target[28] else region.demand.target[28];
        const stock = if (local) |stores| stores[i].stock[28] else region.stock[28];
        x.drugs = if (target > 0) @min(1, stock / (0.25 * target)) else 1;
        if (households.hardship(residents, i)) |rate| x.hardship = rate;
        for (&s.visits) |*v| if (!v.volume(x.damage, renewal)) return false;
        s.schedule();
        s.assess();
        s.state = 2;
    }
    return true;
}

// Use the same world indices as extraction. Never mix up site order
// inside a region with the order of benefit recipients within a country.
pub fn link(data: []const f64, links: []const f64, finance: []f64) bool {
    if (finance.len == 0) return true;
    if (finance.len < 3 or data.len % width != 0 or links.len != data.len / width) return false;
    var rest = finance[3..];
    const labor = @import("siteUpkeep.zig").take([2]f64, &rest, finance[2]) orelse return false;
    const rows: []const Site = @ptrCast(data);
    for (rows, links) |*s, id| {
        if (s.state == 0) continue;
        const i = @import("environmentMonth.zig").index(id, labor.len) orelse return false;
        if (s.state != 2 or labor[i][0] != -1) return false;
        labor[i] = .{ s.force, s.force - s.employed };
    }
    return true;
}

test "insured visits, local medicine, life table and accrued years use the same closing" {
    try std.testing.expectEqual(252, width);
    var data: [width]f64 = @splat(0);
    const s: *Site = @ptrCast(&data);
    s.state = 1;
    s.budget = 14;
    s.guarantee = 0.5;
    s.employed = 50;
    s.years_ready = 1;
    for (&s.visits) |*v| {
        v.need = 10;
        v.orders = 10;
        v.price = 2;
        v.staff = 4;
        v.tools = 1;
        v.productivity = 1;
        v.spillover = 1;
        v.complexity = 1;
        v.labor = 2;
        v.maintenance = 1;
        v.extension_index = 0;
    }
    const x = &s.person;
    x.city = 1;
    x.population = 100;
    x.base = @splat(0.01);
    x.adult = 1;
    x.ages[4] = 1;
    x.coverage = 1;
    x.energy = 1;
    x.automation = 1;
    x.life = 1;
    x.treatment = 1;
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 1;
    r.stock[28] = 1;
    r.demand.target[28] = 8;
    var upkeep: [46 + 57]f64 = @splat(0);
    upkeep[44] = 1;
    (repairs.assets(&upkeep, 1) orelse unreachable)[0].damage = 0.25;
    const renewal = [_]f64{0.25};
    try std.testing.expect(!run(&data, &r, &.{}, &upkeep, &.{}, &.{}));
    try std.testing.expect(!run(data[1..], &r, &.{}, &upkeep, &.{}, &renewal));
    try std.testing.expect(run(&data, &r, &.{}, &upkeep, &.{}, &renewal));
    try std.testing.expectEqual(2, s.state);
    try std.testing.expectEqual(0.5, x.drugs);
    try std.testing.expectEqual(5, s.visits[0].output);
    try std.testing.expectEqual(7.5, s.visits[0].served);
    try std.testing.expectEqual(10, s.visits[0].payouts);
    try std.testing.expectEqual(4.5, s.visits[1].served);
    try std.testing.expectEqual(0, s.visits[2].served);
    try std.testing.expectEqual(24, s.visits[2].sales);
    try std.testing.expectEqual(0.75, x.clinic);
    try std.testing.expectEqual(0.45, x.nursing);
    try std.testing.expectEqual(60, s.force);
    try std.testing.expectEqual(10.0 / 60.0, x.unemployment);
    var forecast = [_]f64{ 0, 1, 2, -1, -1, -1, -1 };
    try std.testing.expect(!link(&data, &.{2}, &forecast));
    try std.testing.expect(link(&data, &.{1}, &forecast));
    try std.testing.expectEqualSlices(f64, &.{ -1, -1, 60, 10 }, forecast[3..]);
    try std.testing.expect(!link(&data, &.{1}, &forecast));
    try std.testing.expect(s.table[27] > 0);
    try std.testing.expect(s.table[22] > s.table[23]);
    try std.testing.expect(s.aged[21 + 4] > 0);
    try std.testing.expect(s.aged[5] > 0);
    try std.testing.expectApproxEqAbs(1, s.aged[44], 1e-14);
    try std.testing.expect(!run(&data, &r, &.{}, &upkeep, &.{}, &renewal));
}

test "only a recorded gap in care reduces the next local workforce" {
    var s = std.mem.zeroes(Site);
    const x = &s.person;
    x.city = 1;
    x.population = 1000;
    x.base = @splat(0.01);
    x.ages[4] = 1;
    x.adult = 0.57;
    x.elder = 0.12;
    x.coverage = 1;
    s.young = 0.31;
    s.employed = 450;
    s.assess();
    try std.testing.expectEqual(480, s.force);
    s.trend = 1;
    s.assess();
    try std.testing.expectEqual(420, s.force);
    try std.testing.expectEqual(420, s.employed);
    try std.testing.expectEqual(0, x.unemployment);
    x.childcare = 1;
    x.nursing = 1;
    s.assess();
    try std.testing.expectEqual(480, s.force);
    try std.testing.expectEqual(60.0 / 480.0, x.unemployment);
}
