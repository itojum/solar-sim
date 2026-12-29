const std = @import("std");
const census = @import("population.zig");
const clamp = std.math.clamp;
const Five = [5]f64;
pub const Site = extern struct {
    // Start of shift. Stock is captured before the grid burns any fuel.
    stock: Five,
    reserve: Five,
    balance: Five,
    cost: Five,
    halted: Five,
    need: [4]f64,
    refining: f64,
    food_use: f64,
    pantry: f64,
    life: f64,
    growers: f64,
    remaining: f64,
    unmanned: f64,
    population: f64,
    coverage: f64,
    growth: f64,
    births: f64,
    deaths: f64,
    war: f64,
    cycling: f64,
    oxygen: f64,
    recovery: f64,
    farm_power: f64,
    nutrients: f64,
    farm_water: f64,
    fuel: f64,
    fuel_power: f64,
    fuel_water: f64,
    // A new delivery or a change in crew invalidates a previous shift.
    renew: f64,
    until: f64,
    daylight: f64,
    light: f64,
    energy: f64,
    food: f64,
    planned: [4]f64,
    feed: f64,
    burn: f64,
    rods: f64,
    recycled: f64,
    water_input: f64,
    power_input: f64,
    cycle_load: f64,
    age: f64,
    active: f64,
};
pub const Result = extern struct {
    stock: Five,
    made: Five,
    used: Five,
    inputs: Five,
    people: [10]f64,
    cycle: [7]f64,
    remaining: f64,
    spoiled: f64,
    opened: f64,
    home: f64,
    production: f64,
    energy: f64,
    food: f64,
    reused: f64,
    until: f64,
    emergency: f64,
};
fn meter(r: *Result, s: *const Site, i: usize, need: f64, input: f64) void {
    const delta = r.stock[i] - s.stock[i];
    const used = if (s.halted[i] != 0) @max(0, -delta) else need + input;
    r.made[i] = @max(0, delta + used);
    r.used[i] = used;
    r.inputs[i] = if (s.unmanned != 0) used else input;
}
pub fn run(row: anytype, w: anytype, d: anytype, day: f64) Result {
    const s = &row.s;
    const x = &row.x;
    const g = &row.g;
    var r = std.mem.zeroes(Result);
    if (s.active == 0) return r;
    const grid = g.body >= 0;
    const city = g.city != 0;
    const auto = s.unmanned != 0;
    const reuse = grid and s.until >= day and w.damage == 0 and w.daylight == s.daylight and
        day - g.last < 30 and @abs(w.energy - s.light) <= x.energy * 0.08 and @abs(w.food - s.food) <= x.food * 0.08 and
        g.nuclear >= s.rods and s.stock[0] >= s.feed + 0.04 * s.reserve[0] and s.stock[4] >= s.burn + 0.1 * s.reserve[4];
    r.stock = s.stock;
    const a = &r.stock;
    const v = s.balance;
    const cap = s.reserve;
    const cost = s.cost;
    const need = if (reuse) s.planned else s.need;
    const feed = if (reuse) s.feed else d.feed;
    const burn = if (reuse) s.burn else d.fuel;
    a[0] -= feed;
    a[4] -= burn;
    r.energy = if (reuse) s.energy else if (grid) d.energy else w.energy;
    r.food = if (reuse) s.food else w.food;
    r.production = if (reuse) @max(0, x.production + s.energy + s.food) else if (grid) d.production else w.production;
    r.reused = @floatFromInt(@intFromBool(reuse));
    const idle = if (reuse or cost[2] == 0) 0 else 1 - @min(if (grid) d.industrial else 1, a[2] / cost[2], a[0] / cost[0], a[4] / cost[4]);
    const load = 1 - idle;
    if (s.cycling != 0) {
        if (reuse) {
            a[2] -= s.power_input;
            a[0] += s.recycled - s.water_input;
            r.cycle = .{ s.water_input, s.power_input, s.recycled, 0, 0, 0, s.cycle_load };
        } else {
            const unallocated = @max(0, a[0] - load * cost[0]);
            const free_water = @max(0, unallocated - need[0]);
            const free_power = @max(0, a[2] - @max(load * cost[2], -v[2] - r.energy));
            const food = @max(0, x.food + r.food);
            const recovered = @min(unallocated, need[0]) * s.recovery;
            const farm = s.farm_power + 0.04 * s.nutrients;
            const power = recovered * 0.12 + g.extracted * g.water_power + food * farm + s.fuel * s.fuel_power;
            const fraction = if (power > 0) @min(1, free_power / power) else 1;
            const fresh = food * (s.farm_water + 0.015 * s.nutrients) + s.fuel * s.fuel_water;
            const wet = if (fresh > 0) @min(fraction, free_water / fresh) else fraction;
            const water_in = fresh * wet;
            const power_in = (recovered * 0.12 + g.extracted * g.water_power) * fraction + (food * farm + s.fuel * s.fuel_power) * wet;
            const returned = recovered * fraction;
            const water_loss = g.extracted * (1 - fraction);
            const food_loss = food * (1 - wet);
            const fuel_loss = s.fuel * (1 - wet);
            r.cycle = .{ water_in, power_in, returned, water_loss, food_loss, fuel_loss, clamp(@min(fraction, wet), 0, 1) };
            a[2] -= power_in;
            a[0] += returned - water_in - water_loss;
            a[3] -= food_loss;
            a[4] -= fuel_loss;
            r.production = @max(0, r.production - food_loss - water_loss - fuel_loss);
        }
    } else r.cycle[6] = 1;
    if (idle != 0) {
        a[0] += idle * cost[0];
        a[2] += idle * cost[2];
        a[4] += idle * cost[4];
        const lost = idle * (cost[2] / s.refining);
        if (!auto) {
            a[1] = clamp(a[1] + v[1] - lost, 0, @max(s.stock[1], cap[1]));
            r.production = @max(0, r.production - lost);
        }
    }
    const dry = @max(0, -(a[0] + v[0]));
    const outage = @max(0, -(a[2] + v[2] + r.energy));
    if (s.growers > 0 and a[0] > 0) r.home = @min(need[2], s.growers, @max(0, x.food_limit - @max(0, x.food + r.food)));
    const net = a[3] + v[3] + r.food + r.home;
    const missing = @max(0, -net);
    r.opened = if (auto) 0 else @min(missing, s.pantry);
    const famine = missing - r.opened;
    a[0] = clamp(a[0] + v[0], 0, @max(s.stock[0] - need[0], cap[0]));
    if (!auto and idle == 0) a[1] = clamp(a[1] + v[1], 0, @max(s.stock[1], cap[1]));
    a[2] = clamp(a[2] + v[2] + r.energy, 0, if (city) @max(s.stock[2], cap[2]) else cap[2]);
    a[3] = clamp(net, 0, @max(s.stock[3], cap[3]));
    const eaten = if (auto) 0 else @max(0, need[2] - r.home - missing);
    r.spoiled = if (auto) 0 else @min(a[3], @max(0, a[3] / s.life - (eaten + s.food_use / 30)));
    a[3] = @max(0, a[3] - r.spoiled);
    a[4] = clamp(a[4] + v[4], 0, if (city) @max(s.stock[4], cap[4]) else cap[4]);
    var metal: f64 = 0;
    if (auto) {
        const mining = @min(load, a[2] / 150, a[0] / 9, a[4] / 12);
        const planned = @max(0, v[1] + 120);
        var lost = planned * (1 - mining);
        if (s.remaining >= 0) {
            const made = @min(planned * mining, s.remaining, @max(0, cap[1] - a[1] + 120));
            lost = planned - made;
            r.remaining = s.remaining - made;
        }
        metal = @min(120, a[1] + planned - lost);
        a[1] = clamp(a[1] + v[1] - lost, 0, cap[1]);
        r.production = @max(0, r.production - lost);
    }
    meter(&r, s, 0, @max(0, need[0] - dry - r.cycle[2]), cost[0] * load + r.cycle[0] + feed);
    meter(&r, s, 1, metal, 0);
    meter(&r, s, 2, @max(0, (if (auto) 150 else need[1]) - outage), cost[2] * load + r.cycle[1]);
    meter(&r, s, 3, if (auto) 0 else eaten + r.spoiled, 0);
    const short = @max(0, -(s.stock[4] - burn + v[4] + idle * cost[4]));
    meter(&r, s, 4, @max(0, (if (auto) 12 else need[3]) - short), cost[4] * load + burn);
    if (grid and s.renew != 0 and idle == 0 and (reuse or d.charge == g.charge) and r.cycle[6] == 1 and dry == 0 and outage == 0 and missing == 0 and
        a[0] > cost[0] + feed + r.cycle[0] + need[0] and a[2] > @max(cost[2], -v[2] - r.energy) + r.cycle[1] and a[4] > burn + cost[4])
    {
        if (reuse) {
            if (s.until > day) r.until = s.until;
        } else if (w.damage <= 0 and s.age >= 360 and (s.coverage < 0 or s.coverage >= 0.99) and a[0] >= cap[0] * 0.35 and a[2] >= cap[2] * 0.35 and a[4] >= cap[4] * 0.35 and (auto or a[3] >= cap[3] * 0.35)) {
            r.until = day + @as(f64, if (auto) 9 else if (s.population >= 1e6) 6 else 2);
        }
    }
    if (auto) return r;
    r.people = census.update(.{ .city = g.city, .colony = x.colony, .coverage = s.coverage, .water = dry, .power = outage, .food = famine, .oxygen = s.oxygen, .water_need = need[0], .power_need = need[1], .food_need = need[2], .industrial = @as(f64, @floatFromInt(@intFromBool(a[1] == 0))) + @as(f64, @floatFromInt(@intFromBool(a[4] == 0))), .population = s.population, .growth = s.growth, .births = s.births, .deaths = s.deaths, .war = s.war });
    r.emergency = @floatFromInt(@intFromBool(w.damage - x.damage >= 0.04 or (s.stock[0] > 0 and dry > 0) or (s.stock[2] > 0 and outage > 0) or (s.stock[3] > 0 and famine > 0)));
    return r;
}
