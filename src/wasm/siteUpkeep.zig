const std = @import("std");

const Repair = struct { population: f64, damage: f64, automation: f64, metal: f64, city: bool };
// Stations forecast the same repair bill as the monthly material reservation.
pub const Factory = extern struct { size: f64, expansion: f64, pit: f64, rate: f64 };
pub const Facility = extern struct { level: f64, built: f64, rate: f64 };
pub const Assets = extern struct {
    unmanned: f64,
    projects: f64,
    lines: f64,
    dome: f64,
    capacity: f64,
    day: f64,
    industry_built: f64,
    dome_built: f64,
    housing_built: f64,
    factories: f64,
    equipment: f64,
    fn vintage(s: Assets, built: f64, year: f64) f64 {
        return 1 + @min(0.5, @max(0, ((s.day - built) / year - 10) / 100));
    }
    pub fn repairs(s: Assets, b: Repair, year: f64, factories: []Factory, equipment: []Facility) f64 {
        return s.estimate(b, year, factories, equipment, false).due;
    }
    // Only the combined closing owns this register outright. Save the
    // individual shares there while summing in the original quote order.
    pub fn estimate(s: Assets, b: Repair, year: f64, factories: []Factory, equipment: []Facility, comptime keep: bool) struct { due: f64, units: f64 } {
        const lines = if (s.lines >= 0) s.lines else if (s.unmanned != 0) 100 else @max(0.02, b.population / 1000);
        var units = 0.35 * s.projects * s.vintage(s.industry_built, year);
        for (factories, 0..) |f, i| {
            const extra = f.expansion + f.pit / @max(0.02, lines);
            const weight = 0.15 * f.size * (1 + extra) * (0.3 + 0.7 * f.rate);
            units += weight;
            if (keep) factories[i].size = weight;
        }
        for (equipment, 0..) |e, i| {
            if (e.level == 0) continue;
            const scale: f64 = if (i == 5) (if (s.unmanned != 0) 6 else 3) else if (i == 3 and s.unmanned == 0) 0.5 else 1;
            const size = if (i == 5) @min(1, @min(250 * lines, 820 + 20 * lines, 12000) / @max(1e-9, 250 * lines)) else 1;
            const weight = e.level * s.vintage(e.built, year) * scale * size * (0.3 + 0.7 * e.rate);
            units += weight;
            if (keep) equipment[i].level = weight;
        }
        if (s.unmanned == 0) {
            units += 0.5 * s.dome * s.vintage(s.dome_built, year);
            units += @min(5, s.capacity / @max(1, b.population)) * s.vintage(s.housing_built, year);
        }
        const automation = 1 / (1 + (b.automation - 1) * 0.085);
        const section = if (b.damage > 0.75) 1 - 3 * (b.damage - 0.75) else 1;
        const scale = units * automation * (1 + b.damage * 2) * section;
        return .{ .due = 0.2 * (b.metal * (scale / @as(f64, if (b.city) 270 else 960)) * 0.105 * 2.1) / 6.7, .units = units };
    }
};

const material = 33;
pub const Terms = extern struct { year: f64, price: f64, mass: [40]f64 };
const Store = extern struct { used: f64, spoiled: f64, held: f64 };
pub const Site = extern struct {
    held: f64,
    due: f64,
    used: f64,
    drawn: f64,
    damage: f64,
    capital: f64,
    capacity: f64,
    demand: f64,
    price: f64,
    investment: f64,
    city: f64,
    abandoned: f64,
    plant: f64,
    blocked: f64,
    population: f64,
    automation: f64,
    metal: f64,
    energy: f64,
    fuel: f64,
    service: f64,
    maintenance_paid: f64,
    maintenance_power: f64,
    maintenance_fuel: f64,
    force: f64,
    employed: f64,
    reference: f64,
    standby: f64,
    civil: f64,
    spoiled: f64,
    assets: Assets,

    fn infrastructure(b: *Site, terms: *const Terms, stores: []const Store) void {
        var demand: f64 = 0;
        var j: usize = 0;
        for (terms.mass, 0..) |mass, i| {
            if (i == 2) continue;
            const p = if (i == material) Store{ .used = b.used, .spoiled = b.spoiled, .held = b.held } else stores[j];
            if (i != material) j += 1;
            demand += mass * (@max(0, p.used - p.spoiled) + @max(0, p.held) / 60);
        }
        b.priceHandling(terms, demand);
    }

    pub fn priceHandling(b: *Site, terms: *const Terms, demand: f64) void {
        const lines = if (b.assets.lines < 0) b.population / 1000 else b.assets.lines;
        const installed = if (b.capital < 0) @max(1, 70 * lines) else b.capital;
        const staff = if (b.force != 0) @min(1, b.employed / b.force) else 0;
        const wage = if (b.reference == 0) 0.15 else b.reference;
        const service = @max(0, (1 - b.damage) * b.service);
        const capacity = installed * @min(service, staff, @as(f64, if (b.energy > 0) 1 else 0), @as(f64, if (b.fuel > 0) 1 else 0.5));
        const retained = installed * (1 - 1.0 / 240.0);
        const price = terms.price * @max(0.5, wage / 0.15);
        const cost = 100 * price;
        b.investment = @min(b.civil * 0.1, @max(0, 1.5 * demand - retained) * cost);
        b.capital = retained + b.investment / cost;
        b.capacity = capacity;
        b.demand = demand;
        b.price = price;
    }

    pub fn repair(b: *Site) void {
        b.drawn = 0;
        if (b.plant == 0 or !(b.due > 0)) return;
        const used = @min(b.due, b.held);
        b.held -= used;
        b.used += used;
        b.drawn = used;
        const auxiliary = b.city != 0 and b.force >= 1 and @min(b.standby, b.force) > 0;
        if (b.damage > 0 and b.blocked == 0 and b.energy <= 0 and (b.damage >= 0.75 or auxiliary) and
            (b.assets.unmanned != 0 or b.population >= 1) and (b.maintenance_power > 0 or b.maintenance_fuel > 0) and b.maintenance_paid != 0 and used > 0)
            b.damage = @max(0, b.damage - 0.03 * b.maintenance_paid * (used / b.due));
        if (used < b.due) b.damage = std.math.clamp(b.damage + (1 - used / b.due) / 480, 0, 1);
    }
};

pub fn take(comptime T: type, rest: *[]f64, amount: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(amount >= 0 and amount <= @as(f64, @floatFromInt(rest.len / width)) and amount == @floor(amount))) return null;
    const n: usize = @intFromFloat(amount);
    const slice: []T = @ptrCast(rest.*[0 .. n * width]);
    rest.* = rest.*[n * width ..];
    return slice;
}

// Pass 1 quotes repairs. The district then pools material in the held
// slots. Pass 2 prices handling with that inventory before drawing repairs.
fn visit(data: []f64, comptime estimate: bool) bool {
    if (data.len == 0) return true;
    var rest = data;
    const terms = &(take(Terms, &rest, 1) orelse return false)[0];
    if (rest.len == 0 or !(terms.year > 0 and terms.price > 0)) return false;
    while (rest.len > 0) {
        const b = &(take(Site, &rest, 1) orelse return false)[0];
        const factories = take(Factory, &rest, b.assets.factories) orelse return false;
        const equipment = take(Facility, &rest, b.assets.equipment) orelse return false;
        const enabled = b.plant != 0 and b.assets.unmanned == 0 and b.abandoned == 0;
        const stores = take(Store, &rest, if (enabled) 38 else 0) orelse return false;
        if (estimate) {
            b.due = if (b.abandoned != 0) 0 else b.assets.repairs(.{ .population = b.population, .damage = b.damage, .automation = b.automation, .metal = b.metal, .city = b.city != 0 }, terms.year, factories, equipment);
        } else {
            b.price = 0;
            if (enabled) b.infrastructure(terms, stores);
            b.repair();
        }
    }
    return true;
}
pub fn quote(data: []f64) bool {
    return visit(data, true);
}
pub fn apply(data: []f64) bool {
    return visit(data, false);
}

test "reservation changes opening logistics demand before the partial repair" {
    var data: [42 + 40 + 38 * 3]f64 = @splat(0);
    data[0] = 365.2425;
    data[1] = 0.004;
    data[2 + material] = 1;
    const b: *Site = @ptrCast(&data[42]);
    b.plant = 1;
    b.damage = 0.75;
    b.metal = 1e6;
    b.population = 500;
    b.assets.capacity = 500;
    b.automation = 1;
    b.maintenance_paid = 1;
    b.maintenance_fuel = 4;
    b.held = 100;
    try std.testing.expect(quote(data[0..0]) and apply(data[0..0]));
    try std.testing.expect(!quote(data[1..]));
    try std.testing.expect(quote(&data));
    try std.testing.expect(b.due > 0);
    b.held = b.due / 2;
    try std.testing.expect(apply(&data));
    try std.testing.expectEqual(b.due / 2 / 60, b.demand);
    try std.testing.expectEqual(b.due / 2, b.drawn);
    try std.testing.expectEqual(0, b.held);
    try std.testing.expectEqual(0.75 - 0.015 + 0.5 / 480.0, b.damage);
}
