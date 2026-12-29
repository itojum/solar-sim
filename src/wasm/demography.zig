const std = @import("std");
const Age = [21]f64;
const term = @as(f64, 30) / 365.2425;
const within = Age{ 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.22, 0.21, 0.2, 0.19, 0.18, 0.35, 0.26, 0.19, 0.114, 0.058, 0.02, 0.0065, 0.0015 };
fn band(i: usize) usize {
    return if (i < 4) 0 else if (i < 8) 1 else if (i < 13) 2 else 3;
}
fn unit(x: f64) f64 {
    return std.math.clamp(x, 0, 1);
}
pub const Month = extern struct {
    ages: Age,
    hazards: Age,
    years: Age,
    shares: [4]f64,
    population: f64,
    station: f64,
    employed: f64,
    trend: [6]f64,
    flows: [6]f64,
    expired: [6]f64,
    means: f64,
    usual: f64,
    support: f64,
    transition: f64,
    prosperity: f64,
    stress: f64,
    strain: f64,
    vacancy: f64,
    unemployed: f64,
    pressure: f64,
    healthy: f64,
    senior: f64,
};
pub fn close(x: Month) [58]f64 {
    var out: [58]f64 = @splat(0);
    var years = x.years;
    var previous: f64 = 0;
    var earned: f64 = 0;
    if (x.employed >= 0) {
        const employed = x.employed / x.population;
        const senior = @min(employed, x.senior);
        const ordinary = (employed - senior) / @max(1e-9, x.shares[1] + x.shares[2]);
        for (4..21) |i| {
            const rate = if (i < 13) ordinary else senior / @max(1e-9, x.shares[3]);
            years[i] = @min(40, x.years[i] + term * @min(1, rate));
            previous += x.years[i] * x.ages[i];
            earned += (years[i] - x.years[i]) * x.ages[i];
        }
    }
    out[42] = if (earned > 0) earned / (previous + earned) else 0;
    const net = x.flows[4] - x.flows[5];
    const opening = @max(1, x.population - net - x.flows[0] + x.flows[1]);
    var expected: f64 = 0;
    for (x.ages, x.hazards) |a, h| expected += a * h;
    const deaths = x.flows[1] / @max(1e-6, expected);
    var carry = x.flows[0];
    var carried_years: f64 = 0;
    var total: f64 = 0;
    const migrant = [_]f64{ 0.18, 0.59, 0.2, 0.03 };
    const crew = [_]f64{ 0, 0.5, 0.5, 0 };
    for (x.ages, x.hazards, 0..) |a, h, i| {
        const alive = @max(0, a * (opening - h * deaths));
        const graduate = if (i == 20) 0 else @min(alive, a * opening * term * if (h > 0) h / std.math.expm1(5 * h) else 0.2);
        const moved = if (x.station != 0) crew[band(i)] * within[i] * x.flows[4] - a * x.flows[5] else migrant[band(i)] * within[i] * net;
        const retained = alive - graduate;
        const next = retained + carry;
        out[21 + i] = if (next > 0) (retained * years[i] + carried_years) / next else years[i];
        carried_years = graduate * years[i];
        out[i] = @max(0, next + moved);
        total += out[i];
        carry = graduate;
    }
    for (0..21) |i| {
        if (total > 0) {
            out[i] /= total;
            out[43 + band(i)] += out[i];
        } else out[i] = x.shares[band(i)] * within[i];
    }
    if (total <= 0) out[43..47].* = x.shares;
    for (0..6) |i| out[47 + i] = x.trend[i] + x.flows[i] - x.expired[i];
    const usual = if (x.usual < 0) x.means else x.usual;
    out[53] = usual + (x.means - usual) / 36;
    const now = 0.5 * x.transition + 0.25 * unit((x.means - 1) / 5) + 0.25 * unit(x.support);
    const prosperity = if (x.prosperity < 0) now else x.prosperity;
    out[54] = prosperity + (now - prosperity) / 120;
    out[55] = x.strain + (x.stress - x.strain) / 120;
    out[56] = x.pressure + (unit((x.vacancy - x.unemployed) / 0.16) - x.pressure) * 0.16;
    const available = out[13] * 0.44 + out[14] * 0.25 + out[15] * 0.08;
    const target = available * unit((x.healthy - 65) / 12) * (0.48 + 0.52 * out[56]);
    out[57] = @min(available, x.senior + (target - x.senior) * 0.12);
    return out;
}
test "surviving centenarians do not leave the last band and accrued years are capped" {
    var x = std.mem.zeroes(Month);
    x.population = 500;
    x.ages[20] = 1;
    x.shares[3] = 1;
    x.years[20] = 40;
    x.senior = 0.5;
    x.employed = 200;
    const r = close(x);
    try std.testing.expectEqual(@as(f64, 1), r[20]);
    try std.testing.expectEqual(@as(f64, 40), r[41]);
    try std.testing.expectEqual(@as(f64, 0), r[42]);
}

// Period life table for 21 five-year bands, with the last band open.
// Hazard inputs are annual. Treatment depends on a real visit and supply.
pub const Population = extern struct {
    ages: Age,
    base: Age,
    population: f64,
    adult: f64,
    elder: f64,
    city: f64,
    station: f64,
    colony: f64,
    blockade: f64,
    education: f64,
    automation: f64,
    medicine: f64,
    energy: f64,
    life: f64,
    leader: f64,
    clinic: f64,
    nursing: f64,
    childcare: f64,
    drugs: f64,
    sanitation: f64,
    treatment: f64,
    longevity: f64,
    adaptation: f64,
    industry: f64,
    hardship: f64,
    coverage: f64,
    damage: f64,
    radiation: f64,
    ring: f64,
    attrition: f64,
    unemployment: f64,
    unrest: f64,
    space: f64,
    safety: f64,
    means: f64,
    usual: f64,
    support: f64,
    prosperity: f64,
    strain: f64,
};
pub fn plan(x: Population) [30]f64 {
    const transition = unit((x.education - 0.52) * 0.64 + 0.12 * (x.automation - 1) + 0.07 * (x.medicine - 1));
    const burden = unit(1.5 * x.unemployment + x.hardship * 0.4 + 0.15 * (1 - x.clinic) + 0.15 * unit(x.elder / 0.12) * (1 - x.nursing) + x.unrest * 0.003 + 0.8 * (1 - x.coverage));
    const wealth = if (x.prosperity >= 0) x.prosperity else 0.5 * transition + 0.25 * unit((x.means - 1) / 5) + 0.25 * unit(x.support);
    const relief = 0.25 * x.childcare + 0.25 * unit(x.space / 0.32);
    const shock = if (x.strain >= 0) @max(0, burden - x.strain) else 0;
    const loss = if (x.usual != 0) unit(1 - x.means / x.usual) else 0;
    const birth = x.adult * x.safety * (0.064 - 0.024 * wealth * (1 - relief) - @max(0.014 * shock, 0.021 * loss));
    const industry = unit(x.industry);
    const hardship = unit(x.hardship);
    const nutrition = 1 - unit(x.coverage);
    const pollution = industry * (1 - 0.15 * (x.energy - 1));
    const injury = 0.00009 * industry * (1 - 0.17 * (x.automation - 1)) * (1 + x.damage * 3);
    const access = x.clinic * (0.58 + 0.42 * unit(x.drugs));
    const treatment = x.treatment * access;
    const longevity = x.longevity * access * (0.65 + 0.35 * x.nursing);
    const radiation = if (x.city != 0) 0 else (if (x.station != 0) @as(f64, 2) else x.radiation) * 0.00022 * (1 - 0.14 * (x.life - 1)) * (1 - 0.7 * x.ring);
    const excess = if (x.colony != 0) @max(0, x.attrition - 0.008) else 0;
    const environment = (radiation + excess) * (1 - 0.66 * x.adaptation);
    const stress = 1 + 0.14 * (1 - access) + 0.16 * hardship + 0.26 * nutrition + 0.08 * burden + 0.035 * pollution;
    const child = (stress + 0.35 * nutrition) * @exp(-1.95 * x.sanitation - 0.55 * treatment);
    const young = stress * @exp(-0.62 * x.sanitation - 0.95 * treatment);
    const mature = stress * @exp(-0.29 * x.sanitation - 1.27 * treatment);
    const old = (stress + 0.1 * (1 - x.nursing)) * @exp(-0.16 * x.sanitation - 0.68 * treatment - 0.6 * longevity);
    var survival: f64 = 1;
    var mortality: f64 = 0;
    var out: [30]f64 = @splat(0);
    const reference = [_]f64{ 0.31, 0.29, 0.28, 0.12 };
    for (x.ages, x.base, 0..) |a, base, i| {
        const risk = if (i < 3) child else if (i < 9) young else if (i >= 13) old else mature;
        const h = base * risk + (if (i >= 3 and i < 13) injury else 0) + environment;
        out[i] = h;
        mortality += a * h;
        out[21] += reference[band(i)] * within[i] * h;
        const left = if (i == 20) 0 else survival * @exp(-5 * h);
        const years = (survival - left) / h;
        out[22] += years;
        const j: f64 = @floatFromInt(i);
        const disability = 0.046 + 0.00058 * j * j + 0.06 * (1 - x.clinic) + 0.04 * hardship + nutrition * 0.08 + (if (i >= 13) 0.09 * (1 - x.nursing) else 0) - 0.024 * treatment;
        out[23] += years * (1 - std.math.clamp(disability, 0, 0.8));
        survival = left;
    }
    out[24] = transition;
    out[25] = burden;
    out[26] = x.population * birth * (1 + 0.012 * x.leader) / 365.2425;
    out[27] = x.population * mortality / 365.2425;
    out[28] = if (x.blockade != 0) x.population * (if (x.city != 0) @as(f64, 0.003) else 0.02) / 365.2425 else 0;
    out[29] = out[26] - out[27] - out[28];
    return out;
}

// Local autonomy is observed before demographic flows are cleared. Include
// colonies without a census, and keep pension origins in insertion order.
const Memory = extern struct {
    population: f64,
    incoming: f64,
    births: f64,
    coverage: f64,
    blocked: f64,
    interruption: f64,
    blockade: f64,
    arrivals: f64,
    adjustment: f64,
    largest: f64,
    reviews: f64,
};
const width = @sizeOf(Month) / 8;
fn length(v: f64, max: usize) ?usize {
    if (!(v >= 0 and @floor(v) == v and v <= @as(f64, @floatFromInt(max)))) return null;
    return @intFromFloat(v);
}
pub fn ledger(data: []f64) bool {
    if (data.len == 0) return false;
    const n = length(data[0], (data.len - 1) / 11) orelse return false;
    const records: []Memory = @ptrCast(data[1..][0 .. 11 * n]);
    for (records) |*r| {
        if (!(r.population > 0)) return false;
        const arrivals = unit(r.incoming / r.population);
        const retain = (1 - unit(unit(r.births / r.population) + arrivals)) * (1 - @as(f64, 1) / 300);
        r.interruption = r.interruption * retain + (1 - unit(r.coverage)) / 300;
        r.blockade = r.blockade * retain + r.blocked / 300;
        r.arrivals = r.arrivals * retain + arrivals;
        const before = r.adjustment;
        r.adjustment = 6 * r.interruption + 4 * r.blockade - 5 * r.arrivals;
        if (arrivals != 0) r.largest = @max(r.largest, @abs(before - r.adjustment));
        r.reviews += 1;
    }
    var rest = data[1 + 11 * n ..];
    while (rest.len != 0) {
        if (rest.len < width + 2) return false;
        const x: *const Month = @ptrCast(&rest[0]);
        const result = close(x.*);
        rest[0..58].* = result;
        const count = length(rest[width], rest.len - width - 2) orelse return false;
        const weights = rest[width + 2 ..][0..count];
        const share = result[42];
        if (count > 0 and share > 0) {
            const id = length(rest[width + 1], count - 1) orelse return false;
            if (weights[id] != 1) {
                for (weights) |*v| v.* *= 1 - share;
                weights[id] += share;
                var sum: f64 = 0;
                for (weights) |*v| {
                    if (v.* < 1e-12) v.* = 0 else sum += v.*;
                }
                if (sum != 1 and sum > 0) for (weights) |*v| {
                    v.* /= sum;
                };
            }
        }
        rest = rest[width + 2 + count ..];
    }
    return true;
}
test "autonomy is measured before flows reset, with or without an age record" {
    var data = [_]f64{ 1, 100, 10, 0, 0, 1, 0, 0, 0, 0, 0, 0 };
    try std.testing.expect(ledger(&data));
    try std.testing.expect(data[8] == 0.1 and data[11] == 1 and data[9] < 0);
    try std.testing.expect(!ledger(data[0..11]));
}
