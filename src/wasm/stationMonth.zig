// One station per owner. The next ferry must see the updated census.
const std = @import("std");
const orbit = @import("orbitMonthly.zig");
const Goods = [5]f64;
const Cargo = [3]f64; // oxygen, repair parts, rations
const Terms = extern struct {
    crew: f64,
    water: f64,
    food: f64,
    retail: f64,
    year: f64,
    mass: Cargo,
};
const Factory = extern struct { size: f64, expansion: f64, pit: f64, rate: f64 };
const Facility = extern struct { level: f64, built: f64, rate: f64 };
const Station = extern struct {
    count: f64,
    index: f64,
    ready: f64,
    budget: f64,
    bill: f64,
    exhaust: f64,
    energy: f64,
    life: f64,
    building: f64,
    navigation: f64,
    lift: f64,
    automation: f64,
    visitors: f64,
    growth: f64,
    basic: f64,
    industrial: f64,
    maintenance: f64,
    oxygen: f64,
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
    home: f64,
    leaving: f64,
    joining: f64,

    fn vintage(s: Station, built: f64, year: f64) f64 {
        return 1 + @min(0.5, @max(0, ((s.day - built) / year - 10) / 100));
    }
    fn repairs(s: Station, b: Site, year: f64, factories: []const Factory, equipment: []const Facility) f64 {
        const lines = if (s.lines >= 0) s.lines else if (s.unmanned != 0) 100 else @max(0.02, b.population / 1000);
        var units = 0.35 * s.projects * s.vintage(s.industry_built, year);
        for (factories) |f| {
            const extra = f.expansion + f.pit / @max(0.02, lines);
            units += 0.15 * f.size * (1 + extra) * (0.3 + 0.7 * f.rate);
        }
        for (equipment, 0..) |e, i| {
            if (e.level == 0) continue;
            const scale: f64 = if (i == 5) (if (s.unmanned != 0) 6 else 3) else if (i == 3 and s.unmanned == 0) 0.5 else 1;
            const size = if (i == 5) @min(1, @min(250 * lines, 820 + 20 * lines, 12000) / @max(1e-9, 250 * lines)) else 1;
            units += e.level * s.vintage(e.built, year) * scale * size * (0.3 + 0.7 * e.rate);
        }
        if (s.unmanned == 0) {
            units += 0.5 * s.dome * s.vintage(s.dome_built, year);
            units += @min(5, s.capacity / @max(1, b.population)) * s.vintage(s.housing_built, year);
        }
        const automation = 1 / (1 + (s.automation - 1) * 0.085);
        const section = if (b.damage > 0.75) 1 - 3 * (b.damage - 0.75) else 1;
        const scale = units * automation * (1 + b.damage * 2) * section;
        return 0.2 * (b.reserve[1] * (scale / 960) * 0.105 * 2.1) / 6.7;
    }
    fn meals(s: Station, b: Site, t: Terms) f64 {
        const people = @max(0.02, (b.population + s.visitors + 15 * s.growth) / 1000);
        const resident = if (s.unmanned != 0) 0 else t.food * (t.retail * s.basic) * people;
        return 30 * (resident + s.industrial) + s.maintenance;
    }
    // A same-body shuttle takes one day at 0.8 km/s plus surface lift.
    fn cost(s: Station, ring: bool, t: Terms, payload: f64) Goods {
        const people = s.joining / 1000;
        const hardware = if (s.joining != 0) 12 + s.joining * 0.34 else 2 + payload * 0.065;
        const hull = hardware * (1 - 0.1 * (s.building - 1));
        const life = 1 - 0.135 * (s.life - 1);
        const water = t.water * people * life + hull * (0.006 + 0.000018);
        const food = t.food * people * (0.82 + 0.18 * life);
        const energy = (2 * people + hull * (0.075 + 0.00055)) * (1 - 0.09 * (s.energy - 1));
        const metal = hull * (0.012 + 0.000026);
        const burn = 0.8 * (1 - 0.035 * (s.navigation - 1)) + (if (ring) 0 else 0.55 * s.lift);
        const fuel = (payload + hull + s.joining * 0.14 + water + food + 0.28 * energy) * std.math.expm1(burn / s.exhaust) * 0.032;
        return .{ water, metal, energy, food, fuel };
    }
};
const Site = extern struct {
    city: f64,
    ring: f64,
    blocked: f64,
    abandoned: f64,
    evacuating: f64,
    plant: f64,
    local: f64,
    population: f64,
    damage: f64,
    stock: Goods,
    reserve: Goods,
    stores: Cargo,
    prices: Cargo,
    shipped: Cargo,
    colony: f64,
    accessible: f64,
    fn usable(b: *const Site, home: *const Site) bool {
        if (b.blocked != 0 or b.accessible == 0) return false;
        return home.evacuating != 0 or b == home or (b.local != 0 and b.ring == 0 and home.ring == 0);
    }
    fn amount(b: *const Site, home: *const Site, i: usize) f64 {
        if (home.evacuating == 0 or home == b) return b.stock[i];
        return @max(0, b.stock[i] - 0.2 * b.reserve[i]);
    }
    fn pantry(b: *const Site, home: *const Site) f64 {
        const keep = if (home.evacuating != 0 and b != home) @max(0, 0.2 * b.reserve[3] - b.stock[3]) else 0;
        return @max(0, b.stores[2] - keep);
    }
};
const Colony = extern struct {
    unrest: f64,
    paid: f64,
    coverage: f64,
    stable: f64,
    stability: f64,
    unmanned: f64,
    power: f64,
    dome: f64,
    farm: f64,
    mine: f64,
    food_delta: f64,
    energy_delta: f64,
    balance: Goods,
    maintenance: Goods,
    fn canExport(c: Colony, b: Site) bool {
        if (b.damage >= 0.3 or c.unrest >= 65 or c.paid < 0.8 or c.coverage < 0.95 or c.stable == 0 or c.stability < 68 or c.power < 2 or c.mine < 2) return false;
        if (b.stock[0] / @max(1, b.reserve[0]) < 0.28 or b.stock[2] / @max(1, b.reserve[2]) < 0.28 or b.stock[4] < b.reserve[4] * 0.12) return false;
        if (c.unmanned == 0 and (b.population < 150 or c.dome < 2 or c.farm < 2 or (b.stock[3] + b.stores[2]) / @max(1, b.reserve[3]) < 0.28)) return false;
        for (b.stock, 0..) |qty, i| {
            if (qty <= b.reserve[i] * 0.7) continue;
            const weather = if (i == 3) c.food_delta else if (i == 2) c.energy_delta else 0;
            if (c.balance[i] + weather > c.maintenance[i] / 30) return true;
        }
        return false;
    }
};

// Validate all stores before withdrawal. Debit the origin first, then
// regional stocks, then preserved meals. Rescue donors keep a 20% buffer.
fn spend(sites: []Site, home: *Site, cost: Goods) bool {
    var total: Goods = @splat(0);
    for (sites) |*b| {
        if (!b.usable(home)) continue;
        for (0..5) |i| total[i] += b.amount(home, i);
        total[3] += b.pantry(home);
    }
    for (cost, total) |n, available| if (!std.math.isFinite(n) or n < 0 or available < n) return false;
    for (cost, 0..) |n, i| {
        var left = n;
        for (0..sites.len + 1) |j| {
            if (left == 0) break;
            const b = if (j == 0) home else &sites[j - 1];
            if ((j > 0 and b == home) or !b.usable(home)) continue;
            const units = @min(left, b.amount(home, i));
            if (units > 0) b.stock[i] -= units;
            left -= units;
        }
        if (i == 3 and left > 0) for (0..sites.len + 1) |j| {
            const b = if (j == 0) home else &sites[j - 1];
            if ((j > 0 and b == home) or !b.usable(home)) continue;
            const units = @min(left, b.pantry(home));
            if (units > 0) b.stores[2] -= units;
            left -= units;
        };
    }
    return true;
}

fn take(comptime T: type, rows: *[]f64, count: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(count >= 0 and count <= @as(f64, @floatFromInt(rows.len / width)) and @floor(count) == count)) return null;
    const words = @as(usize, @intFromFloat(count)) * width;
    const result: []T = @ptrCast(rows.*[0..words]);
    rows.* = rows.*[words..];
    return result;
}
pub fn serve(data: []f64) bool {
    var rows = data;
    const terms = (take(Terms, &rows, 1) orelse return false)[0];
    while (rows.len > 0) {
        const s = &(take(Station, &rows, 1) orelse return false)[0];
        const factories = take(Factory, &rows, s.factories) orelse return false;
        const equipment = take(Facility, &rows, s.equipment) orelse return false;
        const sites = take(Site, &rows, s.count) orelse return false;
        if (!(s.index >= 0 and s.index < s.count and @floor(s.index) == s.index)) return false;
        const b = &sites[@intFromFloat(s.index)];
        var best: ?usize = null;
        for (sites, 0..) |*p, i| {
            p.accessible = 1;
            if (p.colony != 0) {
                const c = (take(Colony, &rows, 1) orelse return false)[0];
                p.accessible = @floatFromInt(@intFromBool(c.canExport(p.*)));
            }
            if (p.local == 0 or p.city == 0 or p.blocked != 0 or p.abandoned != 0 or !(p.population > 1000)) continue;
            if (best == null or p.population > sites[best.?].population) best = i;
        }
        const book = @import("migration.zig").residents(rows, sites.len) orelse return false;
        rows = rows[book.words..];
        s.home = -1;
        if (s.ready == 0 or b.blocked != 0 or b.abandoned != 0 or b.plant == 0) continue;
        const idx = best orelse continue;
        const home = &sites[idx];
        if (home.plant == 0) continue;
        var manifest: [25]f64 = undefined;
        manifest[0..5].* = .{ b.population, terms.crew, s.budget, s.repairs(b.*, terms.year, factories, equipment), s.meals(b.*, terms) };
        manifest[5..8].* = home.stores;
        manifest[8..11].* = .{ s.oxygen, b.stores[1], b.stock[3] + b.stores[2] };
        manifest[11..14].* = home.prices;
        manifest[14..17].* = terms.mass;
        if (!orbit.stations(&manifest)) return false;
        if (manifest[24] == 0) continue;
        s.leaving = manifest[17];
        s.joining = manifest[18];
        if (!spend(sites, home, s.cost(home.ring != 0, terms, manifest[23]))) continue;
        for (manifest[19..22], 0..) |units, i| {
            home.stores[i] = @max(0, home.stores[i] - units);
            home.shipped[i] += units;
            if (i == 0) s.oxygen += units else b.stores[i] += units;
        }
        s.budget -= manifest[22];
        s.bill += manifest[22];
        // The replacement crew leaves after the old crew has landed.
        // Their cash and fund units are already part of the city's pool.
        const station: usize = @intFromFloat(s.index);
        book.training.energy(station, b.stock[2]);
        book.training.energy(idx, home.stock[2]);
        book.move(station, idx, s.leaving);
        book.move(idx, station, s.joining);
        s.home = @floatFromInt(idx);
    }
    return true;
}

test "one ferry per owner, choosing the first largest city and checking funds before launch" {
    const expect = std.testing.expect;
    var data: [8 + 32 + 3 * 30 + 9 + 8 + 1 + 97]f64 = @splat(0);
    data[0..8].* = .{ 12, 1, 1, 0.62, 365.2425, 1, 1, 1 };
    const s: *Station = @ptrCast(&data[8]);
    s.count = 3;
    s.index = 2;
    s.ready = 1;
    s.exhaust = 10;
    s.basic = 1;
    s.automation = 1;
    const sites: []Site = @ptrCast(data[40..130]);
    for (sites) |*b| {
        b.city = 1;
        b.local = 1;
        b.plant = 1;
        b.population = 2000;
        b.stock = @splat(10);
        b.stores = @splat(10);
        b.prices = @splat(1);
    }
    sites[2].city = 0;
    sites[2].population = 6;
    for (sites, 0..) |b, i| data[130 + 3 * i] = b.population;
    try expect(serve(&data));
    try expect(s.home == -1 and sites[0].stock[4] == 10);
    s.budget = 1;
    try expect(serve(&data));
    try expect(s.home == 0 and s.leaving == 1 and s.joining == 7);
    try expect(s.bill > 0 and s.oxygen == s.bill and sites[0].shipped[0] == s.bill);
    try expect(sites[1].stock[4] == 10 and sites[0].stock[4] < 10);
    try expect(!serve(data[0 .. data.len - 1]));
}

test "a rescue can use remote stores but leaves donor reserves intact" {
    const expect = std.testing.expect;
    var sites: [2]Site = @splat(std.mem.zeroes(Site));
    for (&sites) |*b| b.accessible = 1;
    sites[1].stock = @splat(10);
    sites[1].reserve = @splat(10);
    sites[1].stores[2] = 2;
    const order = Goods{ 1, 1, 1, 9, 8 };
    try expect(!spend(&sites, &sites[0], order));
    sites[0].evacuating = 1;
    try expect(!spend(&sites, &sites[0], .{ 1, 1, 1, 9, 9 }));
    try expect(sites[1].stock[0] == 10);
    try expect(spend(&sites, &sites[0], order));
    try expect(sites[1].stock[4] == 2 and sites[1].stock[3] == 2 and sites[1].stores[2] == 1);
}
