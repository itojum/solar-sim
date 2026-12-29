const std = @import("std");
const Row = [92]f64;
const annual = @as(f64, 365.2425) / 30;
const Book = extern struct {
    volume: Row,
    value: Row,
    fn add(self: *Book, i: usize, units: f64, amount: f64) void {
        self.volume[i] += units;
        self.value[i] += amount;
    }
};
const Service = extern struct { served: f64, remote_in: f64, remote_out: f64, quality: f64, supplied: f64, received: f64, price: f64, income: f64, sales: f64, bought: f64, exports: f64, imports: f64 };
const Product = [40]f64;
const Site = extern struct {
    made: Product,
    used: Product,
    output_grade: Product,
    input_grade: Product,
    price: Product,
    services: [8]Service,
    index: f64,
    service_output: f64,
    spent: f64,
    rent: f64,
    units: f64,
    inputs: f64,
    unmanned: f64,
    household: f64,
    kind: f64,
    sales: f64,
    purchases: f64,
    output: f64,
    input: f64,
    exports: f64,
    imports: f64,
    public_cost: f64,
    private_cost: f64,
    public_units: f64,
};
fn post(book: *Book, p: *const Row, s: *const Site) [7]f64 {
    var real: f64 = 0;
    var gross: f64 = 0;
    var intermediate: f64 = 0;
    var exports: f64 = 0;
    var imports: f64 = 0;
    for (0..40) |i| {
        if (s.made[i] == 0 and s.used[i] == 0) continue;
        const output = s.made[i] * s.output_grade[i];
        const input = s.used[i] * s.input_grade[i];
        const value = s.made[i] * s.price[i];
        const cost = s.used[i] * s.price[i];
        book.add(i, output, value);
        book.add(40 + i, input, cost);
        real += (output * p[i] - input * p[40 + i]) * annual;
        gross += value * annual;
        intermediate += cost * annual;
    }
    var volume: f64 = 0;
    for (s.services, 80..) |m, i| {
        const served = (m.served - m.remote_in + m.remote_out) * m.quality;
        book.add(i, served + m.supplied - m.received, (m.served - m.remote_in) * m.price + m.income + m.sales - m.bought);
        volume += (m.supplied - m.received) * p[i];
        volume += served * p[i];
        exports += m.exports * annual;
        imports += m.imports * annual;
    }
    book.add(91, s.units, s.rent);
    book.add(90, s.public_units, s.public_cost);
    book.add(88, s.spent * 100 / s.index, s.spent);
    volume += p[88] * s.spent * 100 / s.index;
    gross += (s.service_output + s.spent) * annual + s.rent * annual;
    real += s.units * p[91] * annual;
    intermediate += s.inputs * annual;
    real += volume * annual;
    const household = if (s.unmanned != 0) 0 else (s.household + s.kind) * annual + s.rent * annual;
    gross += s.sales * annual;
    intermediate += s.purchases * annual;
    real += (s.output - s.input) * p[89] * annual;
    exports += s.exports * annual;
    imports += s.imports * annual;
    gross += (s.public_cost + s.private_cost) * annual;
    intermediate += s.private_cost * annual;
    real += s.public_units * p[90] * annual;
    return .{ exports, imports, household, real, gross, intermediate, gross - intermediate };
}
pub fn closing(rows: []const f64, out: []f64) usize {
    const width = @sizeOf(Site) / 8;
    if (rows.len <= 276 or (rows.len - 276) % width != 0) return 0;
    const n = (rows.len - 276) / width;
    const end = 184 + 7 * n;
    if (end > out.len) return 0;
    const p: *const Row = @ptrCast(rows.ptr);
    @memcpy(out[0..184], rows[92..276]);
    const book: *Book = @ptrCast(out.ptr);
    for (0..n) |i| out[184 + 7 * i ..][0..7].* = post(book, p, @ptrCast(&rows[276 + i * width]));
    for (out[0..end]) |v| if (!std.math.isFinite(v)) return 0;
    return end;
}
pub const Year = extern struct { price: Row, volume: Row, value: Row, factor: f64 };
pub fn link(c: Year) [93]f64 {
    var real: f64 = 0;
    var used: f64 = 0;
    var nominal: f64 = 0;
    var bought: f64 = 0;
    for (0..92) |i| {
        const volume = c.volume[i] * c.price[i] * c.factor;
        if (i >= 40 and i < 80) {
            used += volume;
            bought += c.value[i];
        } else {
            real += volume;
            nominal += c.value[i];
        }
    }
    const factor = (real - used) / (nominal - bought);
    var next = c.price ++ [1]f64{c.factor};
    if (factor > 0 and std.math.isFinite(factor)) {
        for (0..92) |i| next[i] = if (c.volume[i] > 0 and c.value[i] > 0) c.value[i] / c.volume[i] else c.price[i] * c.factor / factor;
        next[92] = factor;
    }
    return next;
}
test "chain linking deducts purchases and leaves a zero year alone" {
    var y = std.mem.zeroes(Year);
    y.price = @splat(1);
    y.factor = 1;
    try std.testing.expectEqual(@as(f64, 1), link(y)[92]);
    y.volume[0] = 10;
    y.volume[40] = 4;
    y.value[0] = 6;
    y.value[40] = 3;
    const out = link(y);
    try std.testing.expectEqual(@as(f64, 2), out[92]);
    try std.testing.expectEqual(@as(f64, 0.5), out[5]);
}

// Reuse the same cumulative Book for all sites, including the population
// denominator of sites that have not opened a plant yet.
const Total = extern struct { amounts: [7]f64, residents: f64, cpi: f64, observed: f64 };
const ClosingSite = extern struct {
    country: f64,
    body: f64,
    residents: f64,
    base: f64,
    quality: [10]f64,
    expenses: [3]f64,
    imputed: f64,
    site: Site,
};
pub fn monthly(data: []f64) bool {
    if (data.len < 297 or !valid(data[296], 1 + (data.len - 297) / 10)) return false;
    const p: *const Row = @ptrCast(data.ptr);
    const book: *Book = @ptrCast(&data[92]);
    const n: usize = @intFromFloat(data[296]);
    const totals: []Total = @ptrCast(data[297..][0 .. 10 * n]);
    const rest = data[297 + 10 * n ..];
    if (rest.len % (@sizeOf(ClosingSite) / 8) != 0) return false;
    const sites: []ClosingSite = @ptrCast(rest);
    @memset(data[297..][0 .. 10 * n], 0);
    for (data[276..286]) |k| if (!valid(k, 40)) return false;
    for (sites) |s| {
        if (!valid(s.country, n) or !valid(s.body, n)) return false;
        totals[@intFromFloat(s.country)].residents += s.residents;
        totals[@intFromFloat(s.body)].residents += s.residents;
    }
    for (sites) |*s| {
        if (s.base < 0) continue;
        const site = &s.site;
        var cost: f64 = 0;
        for (data[276..286], data[286..296], s.quality) |k, q, quality| cost += site.price[@intFromFloat(k)] * q / quality;
        site.index = if (s.base > 0 and cost > 0 and std.math.isFinite(cost)) cost * 100 / s.base else 100;
        for ([_]usize{ 4, 3, 7 }, s.expenses) |k, expense| {
            const m = site.services[k];
            site.service_output += m.sales + m.income - (if (std.math.isNan(expense)) m.remote_in * m.price else expense);
        }
        site.inputs = site.services[4].bought + site.services[7].bought + site.services[3].bought;
        site.rent += s.imputed;
        const amount = post(book, p, site);
        site.made[0..7].* = amount;
        for ([_]f64{ s.country, s.body }) |id| {
            const t = &totals[@intFromFloat(id)];
            for (&t.amounts, amount) |*a, v| a.* += v;
            if (s.residents != 0 and t.residents != 0) {
                t.cpi += site.index * (s.residents / t.residents);
                t.observed = 1;
            }
        }
    }
    for (data[92..276]) |v| if (!std.math.isFinite(v)) return false;
    for (data[297..][0 .. 10 * n]) |v| if (!std.math.isFinite(v)) return false;
    return true;
}
fn valid(v: f64, n: usize) bool {
    return v >= 0 and v < @as(f64, @floatFromInt(n)) and @floor(v) == v;
}
test "monthly CPI includes residents without a producing plant in the denominator" {
    var data: [981]f64 = @splat(0);
    data[296] = 2;
    data[286] = 2;
    const s: []ClosingSite = @ptrCast(data[317..]);
    s[0].body = 1;
    s[0].residents = 2;
    s[0].base = 1;
    s[0].quality = @splat(1);
    s[0].site.price[0] = 1;
    s[0].site.made[0] = 3;
    s[1].body = 1;
    s[1].residents = 2;
    s[1].base = -1;
    try std.testing.expect(monthly(&data));
    try std.testing.expectEqual(100, data[305]);
    try std.testing.expectEqual(100, data[315]);
    try std.testing.expectEqual(3 * annual, data[303]);
    try std.testing.expect(!monthly(data[0..980]));
}
