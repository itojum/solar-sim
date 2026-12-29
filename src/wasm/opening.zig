const std = @import("std");
const smooth = @import("market-settlement.zig").smooth;
const Price = extern struct {
    reference: f64,
    abundance: f64,
    previous: f64,
    freight: f64,
    supply: f64,
    demand: f64,
    sellers: f64,
    cost: f64,
    reference_value: f64,
    demand_value: f64,
    price: f64,
};
const Stock = extern struct {
    balance: f64,
    weather: f64,
    maintenance: f64,
    stock: f64,
    reserve: f64,
    orders: f64,
    freight: f64,
    embedded: f64,
    unit: f64,
    production: f64,
};
const Site = extern struct {
    body: f64,
    index: f64,
    blockade: f64,
    unmanned: f64,
    goods: [5]Stock,
};
fn size(n: f64, max: usize) ?usize {
    if (n >= 0 and n <= @as(f64, @floatFromInt(max)) and @floor(n) == n) return @intFromFloat(n);
    return null;
}
pub fn open(data: []f64) bool {
    if (data.len < 2) return false;
    const bodies = size(data[0], (data.len - 2) / 55) orelse return false;
    const prices: []Price = @ptrCast(data[2..][0 .. 55 * bodies]);
    const rest = data[2 + 55 * bodies ..];
    const n = size(data[1], rest.len / 54) orelse return false;
    const sites: []Site = @ptrCast(rest[0 .. 54 * n]);
    if (!@import("social.zig").offices(rest[54 * n ..])) return false;
    for (sites) |*s| {
        if (bodies == 0) return false;
        const id = size(s.body, bodies - 1) orelse return false;
        for (&s.goods, 0..) |*g, i| {
            if (s.unmanned != 0 and i == 3) continue;
            const m = &prices[5 * id + i];
            const rate = g.balance + g.weather - g.maintenance / 30;
            if (s.blockade == 0) {
                const planned = 90 * @max(0, rate);
                m.supply += g.stock + planned;
                m.reference_value += (g.stock + planned) * s.index;
                m.freight += g.freight * g.stock;
                m.cost += g.stock * @max(0, g.unit - @min(g.freight, g.embedded)) + planned * g.production;
                if (g.stock > 0 or planned > 0) m.sellers += 1;
            }
            const demand = 0.75 * g.reserve + 90 * @max(0, -rate) + g.orders;
            m.demand += demand;
            m.demand_value += demand * s.index;
        }
    }
    for (prices) |*m| {
        if (m.demand == 0) {
            m.freight = 0;
            m.price = m.reference;
            continue;
        }
        const ratio = (m.demand + 1) / (m.supply + 1);
        m.freight = if (m.supply > 0) m.freight / m.supply else 0;
        const base = m.reference * (if (m.supply > 0) m.reference_value / m.supply else m.demand_value / m.demand);
        const clean = if (m.supply > 0) m.cost / m.supply else base;
        m.cost = clean + m.freight;
        const competition = 1 + 0.015 * std.math.clamp(m.sellers - 1, 0, 10);
        const scarcity = std.math.clamp(0.55 + 0.75 * ratio / @sqrt(std.math.clamp(m.abundance, 0.25, 2)), 0.28, 8);
        const quote = std.math.clamp((base * 0.65 + clean * 0.35) * scarcity / competition, base * 0.1, base * 16);
        m.price = smooth(m.previous, quote, ratio > 2.5) + m.freight;
    }
    return true;
}
