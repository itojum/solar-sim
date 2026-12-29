const std = @import("std");
const Origin = extern struct { issuer: f64, weight: f64 };
const Census = extern struct {
    population: f64,
    owner: f64,
    // 0 missing, 1 unchanged, 2 to be written back.
    careers: f64,
    weights: f64,
    years: [21]f64,
    ages: [17]f64,

    fn initializeYears(c: *Census) void {
        if (c.careers != 0) return;
        for (&c.years, 0..) |*year, i| {
            const age = @as(f64, @floatFromInt(i)) * 5 + 2.5;
            year.* = @min(40, @max(0, @min(45, age - 20)) * 0.48 / 0.57);
        }
        c.careers = 2;
    }
};
const width = @sizeOf(Census) / 8;
const Site = struct {
    census: *Census,
    origins: []Origin,

    fn initializeWeights(site: Site) void {
        if (site.census.weights != 0) return;
        site.origins[0] = .{ .issuer = site.census.owner, .weight = 1 };
        site.census.weights = 2;
    }

    fn mix(site: Site, incoming: []const Origin, share: f64) void {
        if (!(share > 0)) return;
        const dest = site.origins;
        for (dest) |*o| {
            if (o.issuer == 0) break;
            o.weight *= 1 - share;
        }
        for (incoming) |source| {
            if (source.issuer == 0) break;
            for (dest) |*o| {
                if (o.issuer != 0 and o.issuer != source.issuer) continue;
                if (o.issuer == 0) o.* = .{ .issuer = source.issuer, .weight = 0 };
                o.weight += source.weight * share;
                break;
            }
        }
        var n: usize = 0;
        var total: f64 = 0;
        for (dest) |o| {
            if (o.issuer == 0) break;
            if (o.weight < 1e-12) continue;
            dest[n] = o;
            total += o.weight;
            n += 1;
        }
        if (total != 1) for (dest[0..n]) |*o| {
            o.weight /= total;
        };
        @memset(dest[n..], .{ .issuer = 0, .weight = 0 });
        site.census.weights = 2;
    }
};
pub const Book = struct {
    words: usize,
    rows: []f64,
    stride: usize,
    fn site(self: Book, i: usize) Site {
        const row = self.rows[i * self.stride ..][0..self.stride];
        return .{ .census = @ptrCast(&row[0]), .origins = @ptrCast(row[width..]) };
    }
    pub fn move(self: Book, from: usize, to: usize, people: f64) void {
        if (self.stride == 0 or people == 0 or from == to) return;
        const src = self.site(from);
        const dst = self.site(to);
        const a = src.census;
        const b = dst.census;
        // Boarding takes an unchanged copy of the source means. The landing
        // fraction uses the destination population including this arrival.
        a.population -= people;
        b.population += people;
        if (a.owner == 0) return;
        a.initializeYears();
        src.initializeWeights();
        if (b.owner == 0 or b.population == 0) return;
        b.initializeYears();
        const share = @min(1, people / b.population);
        var old: f64 = 0;
        var added: f64 = 0;
        for (b.ages, 4..) |residents, i| {
            old += residents * b.years[i] * (1 - share);
            added += residents * a.years[i] * share;
            b.years[i] += (a.years[i] - b.years[i]) * share;
        }
        b.careers = 2;
        if (added > 0) {
            dst.initializeWeights();
            dst.mix(src.origins, added / (old + added));
        }
    }
};

pub fn parse(data: []f64, n: usize) ?Book {
    if (data.len == 0 or n == 0) return null;
    const count = data[0];
    if (count == 0) return .{ .words = 1, .rows = data[1..1], .stride = 0 };
    const limit = (data.len - 1) / n;
    if (limit < width or !(count > 0 and count <= @as(f64, @floatFromInt((limit - width) / 2))) or count != @floor(count)) return null;
    const stride = width + 2 * @as(usize, @intFromFloat(count));
    const book = Book{ .words = 1 + n * stride, .rows = data[1..][0 .. n * stride], .stride = stride };
    for (0..n) |i| {
        const site = book.site(i);
        const owner = site.census.owner;
        if (owner == 0) continue;
        if (!(owner > 0 and owner <= count) or @floor(owner) != owner) return null;
        for (site.origins) |o| {
            if (o.issuer == 0) break;
            if (!(o.issuer > 0 and o.issuer <= count) or @floor(o.issuer) != o.issuer) return null;
        }
    }
    return book;
}

test "successive landings use the updated census and conserve cohort means" {
    var data: [1 + 3 * (width + 6)]f64 = @splat(0);
    data[0] = 3;
    const book = parse(&data, 3).?;
    for (0..3) |i| {
        const c = book.site(i).census;
        c.owner = @floatFromInt(i + 1);
        c.population = 100;
        c.ages = @splat(1);
        c.careers = 1;
        c.years = @splat(c.owner * 10);
    }
    book.move(0, 1, 50);
    book.move(2, 1, 50);
    const b = book.site(1);
    try std.testing.expectEqual(200, b.census.population);
    try std.testing.expectEqual(20, b.census.years[4]);
    try std.testing.expectEqual(20, b.census.years[2]);
    try std.testing.expectEqual(2, b.origins[0].issuer);
    try std.testing.expectEqual(1, b.origins[1].issuer);
    try std.testing.expectEqual(3, b.origins[2].issuer);
    try std.testing.expectApproxEqAbs(@as(f64, 0.5), b.origins[0].weight, 1e-14);
    try std.testing.expectApproxEqAbs(@as(f64, 0.125), b.origins[1].weight, 1e-14);
    try std.testing.expectApproxEqAbs(@as(f64, 0.375), b.origins[2].weight, 1e-14);
    book.move(1, 0, 50);
    try std.testing.expectEqual(15, book.site(0).census.years[20]);
    try std.testing.expectEqual(150, b.census.population);
}

test "missing careers are initialized only on boarding or landing; zero incoming years transfer no origins" {
    var data: [1 + 3 * (width + 4)]f64 = @splat(0);
    data[0] = 2;
    const book = parse(&data, 3).?;
    const a = book.site(0);
    const b = book.site(1);
    a.census.owner = 1;
    a.census.population = 40;
    a.census.careers = 1;
    b.census.owner = 2;
    b.census.population = 10;
    b.census.ages = @splat(1);
    book.move(0, 1, 0);
    try std.testing.expectEqual(0, a.census.weights);
    book.move(0, 1, 10);
    try std.testing.expectEqual(2, a.census.weights);
    try std.testing.expectEqual(0, b.census.weights);
    try std.testing.expectEqual(2, b.census.careers);
    try std.testing.expectEqual(@as(f64, 45) * 0.48 / 0.57 * 0.5, b.census.years[13]);
    book.move(2, 1, 5);
    try std.testing.expectEqual(25, b.census.population);
    try std.testing.expectEqual(0, book.site(2).census.careers);
}

test "drop tiny weights and retain first insertion order after normalization" {
    var data: [1 + 2 * (width + 6)]f64 = @splat(0);
    data[0] = 3;
    const book = parse(&data, 2).?;
    const a = book.site(0);
    const b = book.site(1);
    a.census.owner = 1;
    a.census.population = 40;
    b.census.owner = 2;
    b.census.population = 10;
    b.census.ages = @splat(1);
    b.census.weights = 1;
    b.origins[0] = .{ .issuer = 3, .weight = 1e-14 };
    b.origins[1] = .{ .issuer = 2, .weight = 0.99999999999999 };
    book.move(0, 1, 10);
    try std.testing.expectEqual(2, b.origins[0].issuer);
    try std.testing.expectEqual(1, b.origins[1].issuer);
    try std.testing.expectEqual(0, b.origins[2].issuer);
    try std.testing.expectApproxEqAbs(@as(f64, 1), b.origins[0].weight + b.origins[1].weight, 1e-15);
}

test "zero dictionary uses one word; malformed lengths and absent IDs are rejected" {
    var data: [45]f64 = @splat(0);
    const book = parse(&data, 3).?;
    try std.testing.expectEqual(1, book.words);
    book.move(2, 0, 20);
    data[0] = 1;
    try std.testing.expect(parse(data[0..44], 1) == null);
    data[2] = 1;
    data[43] = 2;
    try std.testing.expect(parse(&data, 1) == null);
}
