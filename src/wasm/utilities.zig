const std = @import("std");
const nav = @import("navigation.zig");
const climate = @import("climate.zig");
const Grid = extern struct {
    body: f64,
    city: f64,
    orbit: f64,
    tech: f64,
    last: f64,
    eclipse: f64,
    orbital: f64,
    beam: f64,
    water: f64,
    reserve: f64,
    fuel: f64,
    fuel_reserve: f64,
    nuclear: f64,
    temperature: f64,
    area: f64,
    emissivity: f64,
    maintenance: f64,
    balance: f64,
    charge: f64,
    capacity: f64,
    input: f64,
    output: f64,
    efficiency: f64,
    cooling: f64,
    refining: f64,
    extracted: f64,
    water_power: f64,
    stock: f64,
};
const Dispatch = extern struct {
    au: f64,
    last: f64,
    irradiation: f64,
    feed: f64,
    nuclear: f64,
    reactor: f64,
    fuel: f64,
    saving: f64,
    heat: f64,
    thermal: f64,
    solar: f64,
    firm: f64,
    load: f64,
    charge: f64,
    curtailed: f64,
    backup: f64,
    industrial: f64,
    production: f64,
    energy: f64,
};
fn buffer(g: *const Grid, charge: *f64, net: f64, days: f64) f64 {
    if (net > 0) {
        const take = @min(net, days * g.input, @max(0, g.capacity - charge.*) / g.efficiency);
        charge.* += take * g.efficiency;
        return -take;
    }
    const give = @min(-net, days * g.output, charge.* * g.efficiency);
    charge.* = @max(0, charge.* - give / g.efficiency);
    return give;
}
fn fourth(x: f64) f64 {
    const y = x * x;
    return y * y;
}
fn dispatch(x: *const climate.Inputs, w: climate.Weather, g: *const Grid, day: f64) ?Dispatch {
    if (g.body < 0) return std.mem.zeroes(Dispatch);
    if (!(g.body < nav.system.count and @floor(g.body) == g.body and day >= 0 and day < 1e9)) return null;
    var au = x.au;
    var last = g.last;
    if (day - last >= 30) {
        const p = nav.endpoint(nav.planet(@intFromFloat(g.body)), day).p;
        au = @sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
        last = day;
    }
    const rated = x.energy;
    const city = g.city != 0;
    const orbit = g.orbit != 0;
    const weather = if (rated > 0) @max(0, 1 + w.energy / rated) else 0;
    const locked = x.kind == 2 or x.kind == 3;
    const long_day = !orbit and (locked or x.period > 2);
    const light: f64 = if (orbit) 1 else if (long_day and w.daylight >= 0) w.daylight else 0.5;
    const daylight = light * (1 - g.eclipse);
    const irradiation = 1361 * @max(0, daylight) / (au * au);
    const share: f64 = if (city) 0.21 else if (orbit) 0.94 else if (g.tech >= 3) 0.4 else if (g.tech == 2) 0.79 else 1;
    const clear = if (long_day and locked) 1 else weather;
    const panels = @min(2.5, 2 * irradiation / 1361 * clear);
    const intensity = @min(1.4, 1 / (au * au));
    const solar = rated * share * panels + g.orbital * intensity;
    const fusion = g.tech == 5 and !city;
    const reactor = if (fusion) @min(@max(0, g.water - 0.04 * g.reserve) / 0.00015, @max(0, rated * 1.05 - solar)) else @min(g.nuclear / 0.000018, rated * @as(f64, if (g.tech >= 3) (if (city) @as(f64, 0.32) else 0.75) else 0));
    const feed = if (fusion) reactor * 0.00015 else 0;
    const nuclear = if (fusion) g.nuclear else @max(0, g.nuclear - reactor * 0.000018);
    const legacy = if (city) @max(0, 0.79 * rated - reactor) else 0;
    const combustion = @min(@max(0, rated - solar - reactor - legacy), if (g.tech >= 2) 0.62 * rated else 0, @max(0, g.fuel - 0.1 * g.fuel_reserve) * 3.4);
    const renewable = @min(legacy, 0.28 * rated);
    const fueled = legacy - renewable;
    const fuel = @min(g.fuel, combustion / 3.4 + fueled * 0.005);
    const baseload = renewable + @min(fueled, @max(0, fuel - combustion / 3.4) / 0.005);
    const replaced = @min(combustion, g.beam * intensity);
    const saving = replaced / 3.4 + @min(baseload - renewable, @max(0, g.beam * intensity - replaced)) * 0.005;
    const ambient = if (city) 0 else fourth(@max(3, std.math.clamp(273 + w.temp, 0, 550) * 0.72));
    var heat = @max(0, g.area * g.emissivity * 5.670374419e-8 * (fourth(g.temperature) - ambient) / 1e6) * g.maintenance * (1 - w.damage);
    if (city) heat += rated * 1.7;
    const firm = baseload + combustion + reactor;
    const gross = solar + firm;
    const generated = gross + @as(f64, if (fusion) 0.42 else 0.85) * reactor + 0.46 * combustion;
    const fraction = if (generated > 0) @min(1, heat / generated) else 1;
    const need = @max(0, rated - g.balance);
    const demand = @max(need, rated * 0.9);
    var charge = g.charge;
    const surplus = firm * fraction - demand;
    const first = buffer(g, &charge, solar * fraction + surplus * daylight, daylight);
    const change = first + buffer(g, &charge, surplus * (1 - daylight), 1 - daylight);
    const converted = @max(0, (solar * fraction + firm * fraction + change) * (1 - g.cooling));
    const actual = @min(converted, x.energy_limit);
    const essential = @max(0, need - g.refining) + g.extracted * g.water_power;
    const industrial = if (g.refining > 0) @min(fraction, std.math.clamp((g.stock + actual - essential) / g.refining, 0, 1)) else fraction;
    return .{ .au = au, .last = last, .irradiation = irradiation, .feed = feed, .nuclear = nuclear, .reactor = reactor, .fuel = @max(0, fuel - saving), .saving = saving, .heat = heat, .thermal = fraction, .solar = solar * fraction, .firm = firm * fraction, .load = need, .charge = charge, .curtailed = @max(0, gross * (1 - fraction) + converted - actual), .backup = change, .industrial = industrial, .production = @max(0, w.production + actual - rated - w.energy), .energy = actual - rated };
}
const shift = @import("shift.zig");
const state = @import("state.zig");
const rations = 31; // materialId.ts
const Input = extern struct {
    x: climate.Inputs,
    g: Grid,
    s: shift.Site,
    stock: f64,
    reserve: f64,
    balance: f64,
    expected: [4]f64,
    warehouse: f64,

    fn open(row: *Input) bool {
        const s = &row.s;
        if (s.active == 0) return true;
        if (row.stock != 0) s.stock = (state.resources(row.stock) orelse return false).*;
        if (row.reserve != 0) s.reserve = (state.resources(row.reserve) orelse return false).*;
        if (row.balance != 0) s.balance = (state.resources(row.balance) orelse return false).*;
        if (row.warehouse != 0) s.pantry = (state.row(row.warehouse) orelse return false)[rations];
        // A delivery, blockade or consumption between days can invalidate
        // the plan even when the backing address has not changed.
        if (s.until >= 0 and (s.stock[0] != row.expected[0] or s.stock[2] != row.expected[1] or
            s.stock[4] != row.expected[2] or s.stock[3] != row.expected[3])) s.until = -1;
        const g = &row.g;
        if (g.body >= 0) {
            g.water = s.stock[0];
            g.reserve = s.reserve[0];
            g.fuel = s.stock[4];
            g.fuel_reserve = s.reserve[4];
            g.balance = s.balance[2];
            g.stock = s.stock[2];
        }
        return true;
    }
};
const Result = extern struct { w: climate.Weather, d: Dispatch, r: shift.Result };
var inputs: [256]Input = undefined;
var results: [960]Result = undefined;
comptime {
    if (@sizeOf(Input) != 135 * 8 or @sizeOf(Result) != 76 * 8) @compileError("utilities ABI");
}
export fn utilityRows() *[256]Input {
    return &inputs;
}
// During calibration the household counts are pinned by the starting
// census. Shipments and closings are boundaries, never inputs to a future day.
fn carry(row: *Input, result: *const Result) void {
    const x = &row.x;
    const w = &result.w;
    x.seed = w.seed;
    x.cloud = w.cloud;
    x.temp = w.temp;
    x.daylight = w.daylight;
    x.damage = w.damage;
    const s = &row.s;
    if (s.active == 0) return;
    const r = &result.r;
    const d = &result.d;
    const g = &row.g;
    s.stock = r.stock;
    s.pantry -= r.opened;
    if (s.unmanned != 0 and s.remaining >= 0) s.remaining = r.remaining;
    if (s.unmanned == 0) s.coverage = r.people[1];
    s.age += 1;
    s.until = if (s.unmanned == 0 and r.people[0] != s.population) -1 else r.until;
    if (r.reused != 0) {
        g.nuclear -= s.rods;
        return;
    }
    s.daylight = w.daylight;
    s.light = w.energy;
    s.energy = r.energy;
    s.food = r.food;
    s.planned = s.need;
    s.water_input = r.cycle[0];
    s.power_input = r.cycle[1];
    s.recycled = r.cycle[2];
    s.cycle_load = r.cycle[6];
    g.stock = s.stock[2];
    if (g.body < 0) return;
    x.au = d.au;
    g.last = d.last;
    g.charge = d.charge;
    g.water = s.stock[0];
    g.fuel = s.stock[4];
    g.nuclear = d.nuclear;
    s.feed = d.feed;
    s.burn = d.fuel;
    s.rods = if (g.tech == 5 and g.city == 0) 0 else d.reactor * 0.000018;
}
export fn utilities(first: f64, n: usize, days: usize) ?*[960]Result {
    if (n == 0 or n > inputs.len or days == 0 or days > 30 or n * days > results.len or !std.math.isFinite(first)) return null;
    for (0..days) |t| {
        const day = first + @as(f64, @floatFromInt(t));
        const season = @cos((day - 9496.5 - 14) * (2 * std.math.pi) / 365.2425);
        for (inputs[0..n], 0..) |*row, i| {
            if (t == 0 and !row.open()) return null;
            var climate_input = row.x;
            if (row.s.active == 0 or row.s.stock[2] <= 0) climate_input.repair = 0;
            const w = climate.advance(climate_input, day, season) orelse return null;
            const d = dispatch(&row.x, w, &row.g, day) orelse return null;
            const result = &results[t * n + i];
            result.* = .{ .w = w, .d = d, .r = shift.run(row, w, d, day) };
            const numbers: *const [76]f64 = @ptrCast(result);
            for (numbers) |value| if (!std.math.isFinite(value)) return null;
            if (t + 1 < days) carry(row, result);
        }
    }
    // Do not publish a partial day if any later calculation fails.
    for (inputs[0..n], results[(days - 1) * n .. days * n]) |*row, *result| {
        if (row.s.active == 0) continue;
        if (row.stock != 0) state.resources(row.stock).?.* = result.r.stock;
        if (row.warehouse != 0) state.row(row.warehouse).?[rations] = row.s.pantry - result.r.opened;
    }
    return &results;
}
test "battery exchanges respect capacity, power, duration and efficiency" {
    var g = std.mem.zeroes(Grid);
    g.capacity = 3;
    g.efficiency = 0.8;
    g.input = 10;
    g.output = 4;
    var charge: f64 = 0;
    try std.testing.expectEqual(@as(f64, -2.5), buffer(&g, &charge, 8, 0.25));
    try std.testing.expectEqual(@as(f64, 1), buffer(&g, &charge, -8, 0.25));
    try std.testing.expectEqual(@as(f64, 0.75), charge);
    try std.testing.expect(utilities(9496.5, 257, 1) == null);
}

test "restocked utilities invalidate a shift and dispatch sees current holdings" {
    var row = std.mem.zeroes(Input);
    row.s.active = 1;
    row.s.stock = .{ 5, 6, 7, 8, 9 };
    row.s.reserve = .{ 50, 60, 70, 80, 90 };
    row.s.balance[2] = -4;
    row.s.until = 10;
    row.expected = .{ 5, 7, 9, 8 };
    try std.testing.expect(row.open());
    try std.testing.expectEqual(10, row.s.until);
    row.s.stock[1] += 1;
    try std.testing.expect(row.open());
    try std.testing.expectEqual(10, row.s.until);
    row.s.stock[2] += 1;
    try std.testing.expect(row.open());
    try std.testing.expectEqual(-1, row.s.until);
    try std.testing.expectEqual(8, row.g.stock);
    try std.testing.expectEqual(-4, row.g.balance);
    try std.testing.expectEqual(90, row.g.fuel_reserve);
}
