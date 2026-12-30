const std = @import("std");
const accounts = @import("households.zig");
const clamp = std.math.clamp;
const Group = extern struct {
    population: f64,
    essential: f64,
    optional: f64,
    order: f64,
    service: f64,
    savings: f64,
    benefits: f64,
    reserve: f64,
    durables: f64,
    leisure: f64,
    bought: f64,
    spent: f64,
    wages: f64,
    support: f64,
    dividends: f64,
    standard: f64,
};
const Service = extern struct {
    demand: f64,
    served: f64,
    quality: f64,
    fn access(s: Service) f64 {
        return if (s.demand != 0) @min(1, s.served / s.demand) else 1;
    }
};
const Goods = extern struct { used: f64, inputs: f64, spoiled: f64, quality: f64 };
const Home = extern struct {
    population: f64,
    sales: f64,
    essential: f64,
    bought: f64,
    order: f64,
    price: f64,
    cpi: f64,
    demand: f64,
    service: f64,
    payroll: f64,
    tax: f64,
    rate: f64,
    premiums: f64,
    payouts: f64,
    dividends: f64,
    force: f64,
    idle: f64,
    unemployment: f64,
    aid: f64,
    target: f64,
    duration: f64,
    hardship: f64,
    basic: f64,
    seats: f64,
    extra: f64,
    visitors: f64,
    infrastructure: f64,
    condition: f64,
    maintenance: f64,
    unrest: f64,
    damage: f64,
    blockade: f64,
    young: f64,
    elder: f64,
    hours: f64,
    welfare: f64,
    services: [8]Service,
    goods: [3]Goods,
    groups: [4]Group,
    coverage: f64,
    care: f64,
    variety: f64,
    leisure: f64,
    realized: f64,
    income: f64,
    poverty: f64,
    means: f64,
    support: f64,
    inequality: f64,
    fn afterTax(b: *Home) f64 {
        const available = @max(0, b.payroll - b.tax);
        b.premiums = @min(available, b.rate * b.payroll);
        return available - b.premiums;
    }
    fn bill(b: *Home) f64 {
        const service = @max(0, @min(b.demand, b.service - b.payouts));
        b.sales += service;
        return service;
    }
    fn visits(b: *Home) void {
        var demand: f64 = 0;
        var served: f64 = 0;
        for (b.services) |s| {
            if (s.demand == 0) continue;
            demand += s.demand;
            served += @min(s.demand, s.served);
        }
        b.coverage = if (demand != 0) served / demand else -1;
    }
    fn amenities(b: *Home) void {
        const medical = b.services[0];
        const nursing = b.services[1];
        const first = medical.access() * quality(medical.quality);
        const second = nursing.access() * quality(nursing.quality);
        b.care = if (medical.demand == 0) (if (nursing.demand == 0) quality(1) else second) else if (nursing.demand == 0) first else @sqrt(first * second);
        var stocked = false;
        for (b.groups) |g| if (g.durables > 0) {
            stocked = true;
            break;
        };
        var variety: f64 = 0;
        for (b.goods, 0..) |g, i| if ((i == 2 and stocked) or g.used > g.inputs + g.spoiled) {
            variety += quality(g.quality) / 3;
        };
        var served: f64 = 0;
        var value: f64 = 0;
        for (b.services) |s| {
            if (s.served == 0) continue;
            served += s.served;
            value += s.served * quality(s.quality);
        }
        b.variety = 0.6 * unit(b.welfare) * variety + 0.4 * b.coverage * (if (served != 0) value / served else quality(1));
        const hours = 20 * (b.young * (1 - b.services[2].access()) + b.elder * (1 - nursing.access()));
        b.leisure = unit(0.75 + (40 - b.hours - hours) / 80);
    }
    fn score(b: *Home, out: [39]f64) void {
        const rooms = (b.seats + b.extra) * ((0.8 + 0.2 * b.infrastructure) * b.condition);
        const condition = quality(rooms / @max(1, b.population + b.visitors)) * unit(b.maintenance);
        const safety = unit(1 - b.unrest / 100) * unit(1 - b.damage) * (if (b.blockade != 0) @as(f64, 0.4) else 1);
        const sum = 0.15 * logValue(condition) + 0.2 * logValue(b.care) + 0.2 * logValue(b.variety) + 0.1 * logValue(b.leisure) + 0.15 * logValue(safety);
        for (&b.groups, 0..) |*g, i| {
            const mean = @exp(sum + 0.2 * logValue(out[8 * i + 7]));
            g.standard = 100 * unit(b.basic) * unit(out[8 * i + 6]) * unit((mean - 0.05) / 0.95);
        }
        b.realized = out[32];
        b.income = out[33];
        b.poverty = out[34];
        b.means = out[35];
        b.support = out[36];
        b.inequality = out[37];
        b.duration = out[38];
        b.hardship = b.unemployment;
    }
};
fn quality(x: f64) f64 {
    return if (x > 0) x / (x + @as(f64, 1) / 3) else 0;
}
fn unit(x: f64) f64 {
    return clamp(x, 0, 1);
}
fn logValue(x: f64) f64 {
    return @log(0.05 + 0.95 * unit(x));
}

fn district(m: *Home, sites: []Home, tax: f64) void {
    var net: f64 = 0;
    var covered: f64 = 0;
    var residents: f64 = 0;
    m.visits();
    if (sites.len > 0) {
        m.force = 0;
        m.idle = 0;
        m.dividends = 0;
        m.service = 0;
        for (&m.groups) |*g| g.savings = 0;
        for (sites) |*b| {
            m.force += b.force;
            m.idle += b.idle;
            net += b.afterTax();
            m.premiums += b.premiums;
            m.payouts += b.payouts;
            m.dividends += b.dividends;
            m.service += b.bill() + b.payouts;
            for (&m.groups, b.groups) |*g, row| g.savings += row.savings;
            b.visits();
            if (b.coverage >= 0) {
                covered += b.coverage * b.population;
                residents += b.population;
            }
        }
        m.unemployment = if (m.force != 0) m.idle / m.force else 0;
        if (residents != 0) m.coverage = covered / residents;
    } else net = m.afterTax();
    const service = m.bill();
    const cpi = m.cpi / 100;
    if (m.coverage < 0) m.coverage = unit((service + m.payouts) / (m.population * cpi * 0.028 * m.target));
    // Score last month's durable stock before posting this month's deliveries.
    m.amenities();
    for (sites) |*b| {
        if (b.coverage < 0) b.coverage = m.coverage;
        b.amenities();
    }
    var x = std.mem.zeroes(accounts.Period);
    x.bill = .{ .population = m.population, .sales = m.sales, .essential = m.essential, .durables = m.bought, .durable_order = m.order, .price = m.price, .tax = tax, .service = service, .service_demand = m.demand, .payroll = net, .dividends = m.dividends, .groups = undefined };
    for (m.groups, 0..) |g, i| {
        x.bill.groups[i] = .{ .population = g.population, .essential = g.essential, .optional = g.optional, .durable = g.order, .service = g.service, .savings = g.savings };
        x.benefits[i] = g.benefits;
    }
    x.floor = 0.03 * cpi;
    x.target = m.target;
    x.aid = m.aid + m.payouts;
    x.unemployment = m.unemployment;
    x.duration = m.duration;
    x.hardship = m.hardship;
    const out = accounts.close(x);
    m.score(out);
    for (&m.groups, 0..) |*g, i| {
        const p = out[8 * i ..][0..8];
        g.bought = p[0];
        g.durables += g.bought;
        g.spent = p[1];
        g.wages = p[2];
        g.support = p[3];
        g.dividends = p[4];
        g.savings = p[5];
    }
    for (sites) |*b| {
        b.score(out);
        const people = b.population / m.population;
        const pay = if (net != 0) @max(0, b.payroll - b.tax - b.premiums) / net else 0;
        const equity = if (m.dividends != 0) b.dividends / m.dividends else 0;
        const purchases = if (m.sales != 0) b.sales / m.sales else 0;
        b.order = 0;
        b.bought = 0;
        for (&b.groups, m.groups, x.bill.groups) |*g, row, opening| {
            const members = if (row.population != 0) g.population / row.population else people;
            g.wages = row.wages * pay;
            g.support = row.support * pay;
            g.dividends = row.dividends * equity;
            g.spent = row.spent * purchases;
            g.reserve = row.reserve * members;
            g.essential = row.essential * people;
            g.optional = row.optional * people;
            g.order = row.order * members;
            g.bought = row.bought * members;
            b.order += g.order;
            b.bought += g.bought;
            g.durables += g.bought;
            g.service = row.service * people;
            g.leisure = row.leisure;
            if (opening.savings > 0) g.savings *= 1 - row.spent / opening.savings;
            g.savings += g.wages + g.support + g.dividends;
        }
    }
}
fn count(x: f64, n: usize) ?usize {
    if (x >= 0 and x <= @as(f64, @floatFromInt(n)) and @floor(x) == x) return @intFromFloat(x);
    return null;
}
pub fn settle(data: []f64) bool {
    const width = @sizeOf(Home) / 8;
    if (data.len == 0) return false;
    var rest = data[1..];
    while (rest.len != 0) {
        if (rest.len < 1 + width) return false;
        const n = count(rest[0], (rest.len - 1 - width) / width) orelse return false;
        const homes: []Home = @ptrCast(rest[1..][0 .. (n + 1) * width]);
        district(&homes[0], homes[1..], data[0]);
        rest = rest[1 + width * (n + 1) ..];
    }
    return true;
}
test "district clears premiums and deposits in city order" {
    try std.testing.expectEqual(146 * 8, @sizeOf(Home));
    var m = std.mem.zeroes(Home);
    m.population = 20;
    m.target = 1;
    m.cpi = 100;
    m.groups[0].population = 20;
    var cities = [_]Home{ m, m };
    for (&cities) |*b| {
        b.population = 10;
        b.groups[0].population = 10;
        b.payroll = 100;
        b.tax = 20;
        b.rate = 0.1;
    }
    district(&m, &cities, 1);
    try std.testing.expectEqual(20, m.premiums);
    try std.testing.expectEqual(70, cities[1].groups[0].savings);
    try std.testing.expectEqual(140, m.groups[0].savings);
}

const Tenant = extern struct { population: f64, savings: f64, capital: f64 };
pub const Rental = extern struct {
    population: f64,
    wage: f64,
    payroll: f64,
    seats: f64,
    extra: f64,
    limit: f64,
    infrastructure: f64,
    condition: f64,
    visitors: f64,
    rate: f64,
    existing: f64,
    rent: f64,
    price: f64,
    expectation: f64,
    ownership: f64,
    vacant: f64,
    burden: f64,
    units: f64,
    cash: f64,
    imputed: f64,
    eligible: f64,
    active: f64,
    damage: f64,
    maintenance: f64,
    reserves: f64,
    capacity: f64,
    profit: f64,
    losses: f64,
    revenue: f64,
    cost: f64,
    status: f64,
    groups: [4]Tenant,

    fn retain(b: *Rental, tax: f64) f64 {
        b.status = 0;
        const fee = b.cash * 0.04;
        if (b.eligible == 0 or !(fee > 0) or !std.math.isFinite(fee)) return 0;
        b.status = 1;
        const sale = fee * b.active;
        if (!(sale > 0)) return 0;
        b.status = 2;
        const capacity = if (b.capacity < 0) 3 * sale else b.capacity;
        const cost = 0.75 * sale + capacity / 30 + sale * 0.25 * @max(0, 1 - (1 - b.damage) * b.maintenance);
        const profit = @max(-b.reserves, sale - cost);
        b.losses = if (profit < 0) b.losses + 1 else 0;
        b.revenue += sale;
        b.cost = b.cost + sale - profit;
        b.profit += profit;
        b.capacity = @max(1e-8, capacity * 0.9 + 0.3 * sale);
        const owed = @max(0, profit) * tax;
        const retained = @min(@max(0, b.capacity - b.reserves), profit - owed);
        b.reserves += retained;
        return owed + retained;
    }
};
// The quantity and quarterly valuation depend on payroll and capacity.
// Actual collections still have to wait for the household deposits.
pub fn quote(b: *Rental, quarter: bool) f64 {
    const wage = @max(0.001, b.wage);
    const normal = 0.18 * @max(wage * 0.2, @min(wage * 2.5, b.payroll / b.population));
    if (b.existing == 0) {
        b.rent = normal;
        b.price = normal * 160;
    }
    const seats = @min(b.seats + b.extra, b.limit) * ((0.8 + 0.2 * b.infrastructure) * b.condition);
    const occupied = @min(b.population, seats);
    b.vacant = if (seats > 0) unit(1 - (b.population + b.visitors) / seats) else 0;
    const tight = clamp(b.population / @max(1, seats), 0, 1.3) - 0.9;
    const target = normal * clamp(1 + 2 * tight, 0.4, 2);
    b.rent += 0.12 * (target - b.rent);
    b.burden = b.rent / wage;
    b.imputed = occupied * b.rent * b.ownership;
    const rent = occupied * b.rent * (1 - b.ownership);
    if (quarter) {
        const fundamental = b.rent * (@as(f64, 365.2425) / 30) * 0.8 * (1 - b.vacant) / @max(0.025, b.rate + 0.02);
        const last = b.price;
        const bid = @max(normal * 12, fundamental * (1 + 3 * b.expectation));
        b.price += 0.35 * (bid - last);
        b.expectation = clamp(0.6 * b.expectation + 0.4 * 4 * (b.price / last - 1), -0.2, 0.2);
    }
    return rent;
}

pub fn housing(data: []f64) bool {
    const width = @sizeOf(Rental) / 8;
    if (data.len < 2 or (data.len - 2) % width != 0) return false;
    const homes: []Rental = @ptrCast(data[2..]);
    for (homes) |*b| {
        const rent = quote(b, data[0] != 0);
        var owners: f64 = 0;
        var people: f64 = 0;
        for (b.groups) |g| {
            owners += @max(0, g.savings);
            people += g.population;
        }
        b.cash = 0;
        for (&b.groups) |*g| {
            const paid = @min(@max(0, g.savings), rent * g.population / @max(1, people));
            b.cash += paid;
            g.savings -= paid;
            owners -= paid;
        }
        const net = b.cash - b.retain(data[1]);
        for (&b.groups) |*g| {
            const share = if (owners > 1e-6) @max(0, g.savings) / owners else g.population / @max(1, people);
            const received = net * share;
            g.savings += received;
            g.capital += received;
        }
        b.units = (b.cash + b.imputed) / b.rent;
    }
    return true;
}

pub fn employment(data: []f64) bool {
    var rest = data;
    while (rest.len > 0) {
        const n = count(rest[0], rest.len - 1) orelse return false;
        if (!@import("labor.zig").largeReconcile(rest[1..][0..n])) return false;
        rest = rest[n + 1 ..];
    }
    return true;
}
test "rent is a transfer even with a cash constrained household" {
    try std.testing.expectEqual(43 * 8, @sizeOf(Rental));
    var data: [45]f64 = @splat(0);
    const r: *Rental = @ptrCast(&data[2]);
    r.wage = 1;
    r.population = 100;
    r.seats = 100;
    r.limit = 100;
    r.condition = 1;
    r.ownership = 0.5;
    r.groups[0] = .{ .population = 50, .savings = 0.1, .capital = 0 };
    r.groups[1] = .{ .population = 50, .savings = 10, .capital = 0 };
    try std.testing.expect(housing(&data));
    try std.testing.expectEqual(0, r.groups[0].savings);
    try std.testing.expectApproxEqAbs(10.1, r.groups[1].savings, 1e-12);
    try std.testing.expect(r.cash < r.imputed);
}

const demography = @import("demography.zig");
const Line = extern struct {
    demand: f64,
    output: f64,
    usage: f64,
    mining: f64,
    technology: f64,
    terrain: f64,
    process: f64,
    scale: f64,
    limit: f64,
    stock: f64,
    inputs: f64,
    forecast: f64,
    estimate: f64,
    price: f64,
    freight: f64,
    rate: f64,
    setup: f64,
    maintenance: f64,
    reserve: f64,
    balance: f64,
    available: f64,
    plan: f64,
    used: f64,
};
const Schedule = extern struct {
    population: f64,
    city: f64,
    station: f64,
    unmanned: f64,
    industry: f64,
    installed: f64,
    power: f64,
    life: f64,
    terraform: f64,
    damage: f64,
    digging: f64,
    refining: f64,
    ice: f64,
    advanced: f64,
    electrolysis: f64,
    cycle: f64,
    nutrients: f64,
    store: f64,
    energy_delta: f64,
    food_delta: f64,
    production: f64,
    total: f64,
    utilization: f64,
    material: f64,
    charge: f64,
    plant: f64,
    level: f64,
    grade: f64,
    lines: [5]Line,
    capacity: f64,
    input: f64,
    output: f64,
    efficiency: f64,
    temperature: f64,
    emissivity: f64,
    area: f64,
    cooling: f64,
    fn run(b: *Schedule) void {
        var production: f64 = 0;
        var potential: f64 = 0;
        var refined: f64 = 0;
        const pop = @max(0.02, b.population / 1000);
        for (&b.lines, 0..) |*r, i| {
            const need = if (b.unmanned != 0) r.mining else pop * r.demand * r.usage;
            var generation = r.terrain;
            if (i == 1) generation *= b.grade;
            if (b.city == 0 and b.station == 0) {
                if (i == 2) generation += 0.19 * @max(0, b.power - 2);
                if (i == 0 and b.ice != 0) generation *= 1.25;
                if (i == 3 and b.advanced != 0) generation += 0.13 * (b.life - 1) * @max(0, 1 - r.terrain);
                if (i == 4 and b.electrolysis != 0) generation = @max(0.95, generation);
            }
            if (i == 3 and b.cycle != 0) generation *= 0.62 + 0.38 * b.nutrients;
            const line = if (i == 3 or i == 0) r.output else r.demand;
            const raw = (if (b.unmanned != 0) r.mining / 100 else line) * b.industry * r.process * generation * (if (i == 1) 1 / b.digging else 1) * (r.scale + (r.technology - 1) * 0.055 + (if (b.city == 0 and i == 3) b.terraform * 0.04 else 0));
            const rated = @min(r.limit, raw);
            const days: f64 = if (b.city != 0) 270 else 960;
            r.reserve = @max(1, @max(need, (if (b.unmanned != 0) r.mining / 100 else r.demand) * b.installed) * days);
            if (i == 3 and b.unmanned == 0) r.reserve = @max(1, (need + r.inputs / 30) * b.store);
            const forecast = @max(need, r.forecast / 30);
            const recovery = if (r.estimate != 0) (r.price - r.freight) / r.estimate else 1;
            const dispatch = forecast + if (recovery >= 1) @max(0, r.reserve - r.stock) / 60 else 0;
            const shifts = if (recovery < 0.48) @as(f64, 0.8) else if (recovery < 0.85) 0.8 + 0.2 * recovery else 1;
            const rate = r.rate * (if (r.setup != 0) @as(f64, 29) / 30 else 1);
            const made = @min(rated * shifts * rate, dispatch) * (1 - b.damage);
            r.available = 30 * rated * shifts * rate * (1 - b.damage);
            r.plan = 30 * made;
            r.balance = made - need;
            // Keep the daily amount as well. Dividing the monthly plan
            // back down would change subsequent inventory rounding.
            r.used = made;
            if (i == 1) refined = made;
            potential += rated;
            production += made;
        }
        if (b.lines[2].used == 0) b.energy_delta = 0;
        if (b.lines[3].used == 0) b.food_delta = 0;
        const costs = [_]f64{ b.refining * refined, 0.012 * b.digging * refined, 0.008 * b.digging * refined };
        const metal = &b.lines[1];
        const bounded = costs[0] != 0 and metal.available > 0;
        for ([_]usize{ 2, 0, 4 }, costs) |i, cost| {
            const r = &b.lines[i];
            r.balance -= cost;
            if (bounded) {
                const supply = r.stock + 30 * (r.balance + cost) - r.maintenance;
                metal.available = @min(metal.available, @max(0, supply) * (costs[0] / b.refining) / cost);
            }
            r.maintenance = cost;
        }
        b.utilization = if (potential > 0) production / potential * (b.industry / b.installed) else 0;
        b.production = production;
        b.total = @max(0, production + b.energy_delta + b.food_delta);
        const rated = if (b.level > 0) b.plant * 2 else 0;
        b.capacity = rated * (0.25 + 0.18 * b.material);
        b.input = rated * 0.72;
        b.output = rated * 0.62;
        b.efficiency = 0.88 + 0.016 * b.material;
        b.charge = @min(b.charge, b.capacity);
        b.temperature = 335 + 13 * (b.material - 1);
        b.emissivity = 0.85 + 0.02 * (b.material - 1);
        b.area = @max(0, b.plant * 2.8 * 2400 * (1 + 0.055 * ((if (b.level < 0) @as(f64, 1) else b.level) - 1)));
        b.cooling = if (b.material >= 4) 0.014 else 0;
    }
};
pub fn refresh(data: []f64) bool {
    const width = @sizeOf(Schedule) / 8;
    const people = @sizeOf(demography.Population) / 8;
    if (data.len % (width + people) != 0) return false;
    var rest = data;
    while (rest.len > 0) {
        const b: *Schedule = @ptrCast(rest.ptr);
        const plan: *const demography.Population = @ptrCast(&rest[width]);
        if (b.unmanned == 0) rest[width..][0..30].* = demography.plan(plan.*);
        b.run();
        rest = rest[width + people ..];
    }
    return true;
}
test "idle refinery cannot draw nonexistent coolant" {
    try std.testing.expectEqual(151 * 8, @sizeOf(Schedule));
    try std.testing.expectEqual(79 * 8, @sizeOf(demography.Population));
    var data: [230]f64 = @splat(0);
    const b: *Schedule = @ptrCast(&data);
    b.unmanned = 1;
    b.digging = 1;
    b.refining = 1;
    b.installed = 1;
    b.industry = 1;
    b.grade = 1;
    var metal = &b.lines[1];
    metal.demand = 1;
    metal.mining = 100;
    metal.terrain = 1;
    metal.process = 1;
    metal.technology = 1;
    metal.scale = 1;
    metal.limit = 100;
    metal.rate = 1;
    try std.testing.expect(refresh(&data));
    try std.testing.expectEqual(30, metal.plan);
    try std.testing.expectEqual(0, metal.available);
    try std.testing.expectEqual(-0.012, b.lines[0].balance);
    try std.testing.expect(!refresh(data[0..229]));
}

// Reuse the gross plan. A move changes consumption, not scheduled output.
pub fn resettle(data: []f64) bool {
    const people = @sizeOf(demography.Population) / 8;
    const stride = people + 20;
    if (data.len % stride != 0) return false;
    var rest = data;
    while (rest.len > 0) : (rest = rest[stride..]) {
        const p: *const demography.Population = @ptrCast(rest.ptr);
        const thousands = @max(0.02, p.population / 1000);
        rest[0..30].* = demography.plan(p.*);
        for (0..5) |i| {
            const line = rest[people + 4 * i ..][0..4];
            line[0] = line[0] / 30 - thousands * line[1] * line[2] - line[3];
        }
    }
    return true;
}
