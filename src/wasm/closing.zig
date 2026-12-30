const std = @import("std");

const Account = extern struct {
    gross: f64,
    intermediate: f64,
    gdp: f64,
    services: f64,
    real: f64,
    output: f64,
    inputs: f64,
    trade: f64,
    operating: f64,
    surplus: f64,
    posted: f64,
};
const Posting = extern struct {
    source: [3]f64,
    destination: [3]f64,
    carrier: f64,
    departure_index: f64,
    arrival_index: f64,
    value: f64,
    goods: f64,
    materials: f64,
    landed: f64,
    duty: f64,
    haulage: f64,
};
const Journal = extern struct {
    count: f64,
    annual: f64,
    price: f64,
    volume: f64,
    value: f64,
    fn post(j: *Journal, accounts: []Account, ids: [3]f64, index: f64, output: f64, inputs: f64) bool {
        if (output == 0 and inputs == 0) return true;
        const net = output - inputs;
        const volume = net * 100 / index;
        j.volume += volume;
        j.value += net;
        const real = volume * j.price;
        for (ids, 0..) |v, k| {
            if (!(v >= 0 and v < j.count and @floor(v) == v)) return false;
            const a = &accounts[@intFromFloat(v)];
            a.posted = 1;
            a.gross += output * j.annual;
            a.intermediate += inputs * j.annual;
            a.gdp += net * j.annual;
            a.services += net * j.annual;
            a.real += real * j.annual;
            a.output += output * j.annual;
            a.inputs += inputs * j.annual;
            a.trade += real * j.annual;
            if (k == 1) {
                a.operating += net * j.annual;
                a.surplus += net * j.annual;
            }
        }
        return true;
    }
};

// Record the seller, importer, then returning carrier for every invoice.
// The same account may occur more than once, including in one invoice.
pub fn margins(data: []f64) bool {
    if (data.len < 5) return false;
    const j: *Journal = @ptrCast(data.ptr);
    if (!(j.count >= 0 and j.count <= @as(f64, @floatFromInt((data.len - 5) / 11)) and j.count == @floor(j.count))) return false;
    const end = 5 + 11 * @as(usize, @intFromFloat(j.count));
    const accounts: []Account = @ptrCast(data[5..end]);
    if ((data.len - end) % 15 != 0) return false;
    const deals: []const Posting = @ptrCast(data[end..]);
    for (deals) |d| {
        if (!j.post(accounts, d.source, d.departure_index, d.value - d.goods, d.materials + d.haulage)) return false;
        if (!j.post(accounts, d.destination, d.arrival_index, d.landed - d.value - d.duty, 0)) return false;
        if (d.carrier >= 0 and !j.post(accounts, .{ d.destination[0], d.carrier, d.destination[2] }, d.arrival_index, d.haulage, 0)) return false;
    }
    return true;
}

const Basic = extern struct {
    stock: f64,
    reserve: f64,
    spot: f64,
    freight: f64,
    catalogue: f64,
    index: f64,
    cost: f64,
    price: f64,
    prior_freight: f64,
    direct: f64,
    share: f64,
    net: f64,
    arrived: f64,
    local: f64,
};
pub fn basics(data: []f64) bool {
    if (data.len % 14 != 0) return false;
    const goods: []Basic = @ptrCast(data);
    for (goods) |*g| {
        g.reserve *= 0.75;
        g.local = if (g.cost != 0 or (g.stock != 0 and g.share != 0)) 1 else 0;
        if (g.local == 0) {
            g.price = g.spot;
            continue;
        }
        const reference = g.catalogue * g.index;
        const fill = if (g.reserve > 0) g.stock / g.reserve else 1;
        const pressure = @max(0.75, 1 + (1 - fill) * @as(f64, if (fill < 1) 1 else 0.25));
        const cost = @min(reference * 8, if (g.cost != 0) g.cost else reference);
        const local = (0.5 * reference + 0.5 * cost) * pressure;
        const quote = if (g.stock > 0 and g.arrived != 0) local * (1 - g.share) + g.net * @max(1, pressure) else local;
        const previous = g.price - g.prior_freight;
        const rising = fill < 0.68 and quote > previous;
        const change = (quote - previous) * @as(f64, if (rising) 0.42 else 0.24);
        const limit = previous * @as(f64, if (rising) 0.38 else 0.2);
        g.freight = if (g.stock > 0) g.direct else 0;
        g.price = (if (previous > 0) previous + @max(-previous * 0.16, @min(limit, change)) else quote) + g.freight;
    }
    return true;
}

test "a foreign carrier earns transport once at the destination" {
    var d: [53]f64 = @splat(0);
    d[0..5].* = .{ 3, 1, 1, 0, 0 };
    d[38..53].* = .{ 0, 1, 2, 0, 1, 2, 1, 100, 100, 20, 10, 2, 25, 1, 3 };
    try std.testing.expect(margins(&d));
    try std.testing.expectEqual(12, d[3]);
    try std.testing.expectEqual(12, d[7]);
    try std.testing.expectEqual(12, d[24]);
    try std.testing.expect(!margins(d[0..52]));
}

test "local scarcity smooths the net quote before adding direct freight" {
    var d = [_]f64{ 1, 8, 20, 10, 10, 1, 5, 6, 1, 2, 0, 0, 0, 0 };
    try std.testing.expect(basics(&d));
    try std.testing.expectEqual(6, d[1]);
    try std.testing.expectEqual(8.9, d[7]);
    try std.testing.expectEqual(2, d[3]);
}
