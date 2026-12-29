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
