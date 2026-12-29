const std = @import("std");

fn count(v: f64, bound: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(bound)) and v == @floor(v))) return null;
    return @intFromFloat(v);
}
fn take(comptime T: type, rest: *[]f64, amount: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    const n = count(amount, rest.len / width) orelse return null;
    const result: []T = @ptrCast(rest.*[0 .. n * width]);
    rest.* = rest.*[n * width ..];
    return result;
}
const Firm = extern struct {
    cash: f64,
    advanced: f64,
    raised: f64,
    reinvested: f64,
    capacity: f64,
    payroll: f64,
    revenue: f64,
    deposits: f64,
    merchant_due: f64,
    float: f64,
    profit: f64,
    rate: f64,
    operating: f64,
    closed: f64,
    arrears: f64,
    bad_debt: f64,
    subsidy: f64,
    wage_claim: f64,
    fn spare(x: Firm) f64 {
        if (x.operating == 0 or x.profit <= 0 or x.arrears != 0 or x.subsidy != 0 or x.wage_claim != 0) return 0;
        return x.cash - @max(0.45 * x.capacity, x.payroll) - x.deposits - x.merchant_due - @max(x.advanced, x.float);
    }
};
const Claim = extern struct { supplier: f64, amount: f64, posted: f64 };
const Batch = extern struct {
    issuer: f64,
    order: f64,
    bid: f64,
    cost: f64,
    blockade: f64,
    unmanned: f64,
    evacuating: f64,
    ingredients: f64,
};
const Ingredient = extern struct {
    item: f64,
    units: f64,
    stock: f64,
    reserve: f64,
    price: f64,
    made: f64,
    share: f64,
};

// Match inquiries in site and recipe order. Stores constrain the batch but
// are only a quote; the production auction still allocates the actual goods.
pub fn fund(data: []f64) bool {
    if (data.len == 0) return true;
    if (data.len < 4) return false;
    var rest = data[4..];
    const firms = take(Firm, &rest, data[2]) orelse return false;
    const claims = take(Claim, &rest, data[3]) orelse return false;
    if (firms.len == 0) return false;
    for (claims) |*c| {
        if (count(c.supplier, firms.len - 1) == null) return false;
        c.posted = 0;
    }
    while (rest.len != 0) {
        const b = (take(Batch, &rest, 1) orelse return false)[0];
        const recipe = take(Ingredient, &rest, b.ingredients) orelse return false;
        const x = &firms[count(b.issuer, firms.len - 1) orelse return false];
        if (b.blockade != 0 or b.unmanned != 0 or b.evacuating != 0 or !(b.order > 0)) continue;
        if (x.rate == 0 or x.closed != 0 or x.arrears != 0 or x.bad_debt != 0 or x.subsidy != 0) continue;
        if (b.cost == 0 or !(b.bid > b.cost)) continue;
        var quantity = b.order;
        var inputs: f64 = 0;
        for (recipe) |r| {
            if (!(r.units > 0)) continue;
            const free = if (r.item < 5) r.stock - data[0] * r.reserve else r.stock;
            quantity = @min(quantity, @max(0, free) / r.units);
            inputs += r.price * r.units;
        }
        if (!(quantity > 0 and b.bid > inputs)) continue;
        var need = @min(x.capacity - x.raised, quantity * inputs - @max(0, x.cash) - x.revenue);
        for (recipe) |r| {
            if (!(need > 0)) break;
            if ((r.item != 1 and r.item < 5) or !(r.made > 0) or r.share == -1) continue;
            if (claims.len == 0) return false;
            const c = &claims[count(r.share, claims.len - 1) orelse return false];
            const supplier = &firms[@intFromFloat(c.supplier)];
            const paid = @min(need, data[1] * supplier.spare());
            if (!(paid > 0)) continue;
            supplier.cash -= paid;
            supplier.reinvested += paid;
            c.amount += paid;
            c.posted = 1;
            x.cash += paid;
            x.raised += paid;
            need -= paid;
        }
    }
    return true;
}

test "two plants use the supplier's remaining cash and preserve prior shares" {
    try std.testing.expectEqual(18 * 8, @sizeOf(Firm));
    try std.testing.expect(fund(&.{}));
    const shares = 4 + 3 * 18;
    const orders = shares + 6;
    var d: [orders + 2 * 15]f64 = @splat(0);
    d[0..4].* = .{ 0.45, 0.02, 3, 2 };
    // Leave 100 after wages, deposits, customer refunds and a cargo advance.
    d[4..17].* = .{ 160, 25, 0, 2, 20, 20, 0, 10, 5, 21, 1, 1, 1 };
    d[shares..orders].* = .{ 0, 5, 0, 0, 0, 0 };
    for (0..2) |i| {
        const plant = 4 + 18 * (i + 1);
        d[plant + 4] = 50;
        d[plant + 11] = 1;
        const j = orders + i * 15;
        d[j..][0..15].* = .{ @floatFromInt(1 + i), 100, 5, 2, 0, 0, 0, 1, 8, 1, 100, 0, 1, 100, @floatFromInt(i) };
    }
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(7, d[shares + 1]);
    try std.testing.expectEqual(1.96, d[shares + 4]);
    try std.testing.expectEqual(156.04, d[4]);
    try std.testing.expectEqual(5.96, d[7]);
    try std.testing.expectEqual(2, d[4 + 18 + 2]);
    try std.testing.expectEqual(1.96, d[4 + 36 + 2]);
    try std.testing.expect(!fund(d[0 .. d.len - 1]));
    d[shares] = 3;
    try std.testing.expect(!fund(&d));
}

test "basic stock reserves constrain the batch; grant only the unfinanced amount" {
    const claim = 4 + 2 * 18;
    const order = claim + 3;
    var d: [order + 15]f64 = @splat(0);
    d[0..4].* = .{ 0.45, 0.02, 2, 1 };
    d[4] = 1000;
    d[4 + 10] = 1;
    d[4 + 12] = 1;
    const buyer = 4 + 18;
    d[buyer + 4] = 100;
    d[buyer + 6] = 1;
    d[buyer + 11] = 1;
    d[order..].* = .{ 1, 100, 5, 2, 0, 0, 0, 1, 1, 2, 45, 100, 1, 50, 0 };
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(0, d[claim + 2]);
    d[order + 10] = 50;
    try std.testing.expect(fund(&d));
    try std.testing.expectEqual(4, d[buyer]);
    try std.testing.expectEqual(4, d[claim + 1]);
    try std.testing.expectEqual(50, d[order + 10]);
}
