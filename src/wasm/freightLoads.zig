const std = @import("std");
const market = @import("market.zig");
const rules = @import("rules.zig");
const fleet = @import("fleet.zig");
const Manifest = extern struct {
    store: market.Store,
    mass: f64,
    volume: f64,
    requested: f64,
    pending: f64,
    budget: f64,
    ask: f64,
    available: f64,
    largest_mass: f64,
    largest_volume: f64,
    small_mass: f64,
    small_volume: f64,
    resale: f64,
    loop: f64,
    contract: f64,
    convoy: f64,
    dock: f64,
    dock_bid: f64,
    dock_need: f64,
    room: f64,
    ground: f64,
    sailing: f64,
    critical: f64,
    forecast: f64,
    held: f64,
    lead: f64,
    days: f64,
    want: f64,
    quantity: f64,
    fill: f64,
    action: f64,
    fn capacity(m: Manifest, mass: f64, volume: f64) f64 {
        return @min(mass / m.mass, volume / m.volume);
    }
    fn lot(m: Manifest, days: f64) f64 {
        const s = m.store;
        const d = market.demand(s);
        const i = s.index;
        const processed = (i >= 15 and i <= 26) or (i >= 28 and i <= 36);
        return rules.lot(.{
            .qty = m.requested,
            .days = days,
            .pending = m.pending,
            .budget = m.budget,
            .ask = m.ask,
            .available = m.available,
            .maximum = m.capacity(m.largest_mass, m.largest_volume),
            .minimum = m.capacity(m.small_mass, m.small_volume),
            .resale = m.resale,
            .loop = m.loop,
            .own = d.displaced,
            .processed = if (processed) 1 else 0,
            .goal = if (processed) d.goal else s.target,
            .stock = s.held,
            .used = s.used,
            .made = s.made,
            .shortage = d.wanted - m.pending,
            .contract = m.contract,
            .convoy = m.convoy,
            .dock_bid = m.dock_bid,
            .dock_gap = m.dock_need - s.held - m.pending,
            .room = m.room,
            .ground = m.ground,
        })[0];
    }
};
const Hold = extern struct {
    skip: f64,
    days: f64,
    mass: f64,
    volume: f64,
    max_mass: f64,
    max_volume: f64,
    quantity: f64,
};
pub fn plan(data: []f64) bool {
    const n = @sizeOf(Manifest) / 8;
    if (data.len < n or (data.len - n) % 7 != 0) return false;
    const m: *Manifest = @ptrCast(data.ptr);
    const holds: []Hold = @ptrCast(data[n..]);
    if (!(m.mass > 0 and m.volume > 0)) return false;
    m.action = 0;
    if (holds.len == 0) {
        m.want = m.lot(m.days);
        if (!(m.want > 0)) return true;
        m.fill = @max(m.mass * m.want / m.small_mass, m.volume * m.want / m.small_volume);
        if (m.lead != 0 and m.dock != 0 and m.fill > 0.1) return true;
        const need = if (m.critical > 0) @max(m.store.used, m.forecast) else m.store.used;
        const urgent = need > 0 and m.held + m.pending < need;
        const wait = m.lead == 0 and m.sailing == 0 and m.fill < 1 and m.days >= 60 and !urgent;
        m.quantity = if (m.lead != 0) @min(m.want, m.capacity(m.small_mass, m.small_volume)) else m.want;
        m.action = if (wait) 2 else 1;
        return true;
    }
    const i = m.store.index;
    const divisible = (i >= 5 and i <= 26) or (i >= 33 and i <= 36);
    for (holds) |*h| {
        h.quantity = 0;
        if (h.skip != 0) continue;
        var quantity = m.lot(h.days);
        if (!(quantity > 0)) {
            if (m.convoy == 0) h.quantity = -1;
            continue;
        }
        if (m.dock != 0) quantity = @min(quantity, 0.1 * m.capacity(h.max_mass, h.max_volume));
        if (m.resale < 0 and (m.convoy != 0 or divisible)) {
            const free = m.capacity(h.max_mass - h.mass, h.max_volume - h.volume);
            if (free <= 1e-9) continue;
            if (quantity > free) quantity = free * (1 - 1e-12);
        }
        h.mass += quantity * m.mass;
        h.volume += quantity * m.volume;
        if (@max(h.mass / h.max_mass, h.volume / h.max_volume) <= 1) h.quantity = quantity;
    }
    return true;
}
test "hold limits apply to split industrial shipments but staples must fit" {
    try std.testing.expectEqual(44, @sizeOf(Manifest) / 8);
    var d: [51]f64 = @splat(0);
    const m: *Manifest = @ptrCast(&d);
    m.store.index = 15;
    m.store.target = 100;
    m.store.used = 10;
    m.mass = 1;
    m.volume = 2;
    m.requested = 10;
    m.budget = 100;
    m.ask = 1;
    m.available = 100;
    m.largest_mass = 100;
    m.largest_volume = 100;
    m.small_mass = 20;
    m.small_volume = 40;
    m.resale = -1;
    m.contract = 10;
    d[44..].* = .{ 0, 1, 0, 0, 20, 12, 0 };
    try std.testing.expect(plan(&d));
    try std.testing.expectEqual(@as(f64, 6 * (1 - 1e-12)), d[50]);
    m.store.index = 28;
    d[44..].* = .{ 0, 1, 0, 0, 20, 12, 0 };
    try std.testing.expect(plan(&d));
    try std.testing.expectEqual(@as(f64, 0), d[50]);
    m.days = 60;
    m.available = 10;
    m.held = 100;
    try std.testing.expect(plan(d[0..44]));
    try std.testing.expectEqual(@as(f64, 2), m.action);
}

// A through shipment bears both legs' risks. An extra parcel pays only
// the incremental burn; a dedicated departure also pays crew and depot.
const Dispatch = extern struct {
    terms: rules.Offer,
    first: fleet.Voyage,
    second: fleet.Voyage,
    mode: f64,
    duration: f64,
    time: f64,
    efficiency: f64,
    crew: f64,
    depot: f64,
    goods: f64,
    budget: f64,
    stock: [5]f64,
    reserves: [5]f64,
    cost: [5]f64,
    previous: [5]f64,
    book: [5]f64,
    prices: [5]f64,
    result: [4]f64,
    materials: f64,
    status: f64,
    gross: f64,
    imported: f64,
    margin: f64,
};
pub fn quote(data: []f64) bool {
    if (data.len != @sizeOf(Dispatch) / 8) return false;
    const d: *Dispatch = @ptrCast(data.ptr);
    const t = &d.terms;
    d.status = 0;
    if (d.mode == 0) {
        for (0..5) |i| {
            const reserve = if (i == 1 or i == 4) d.reserves[i] * 0.2 else 0;
            if (d.cost[i] < 0 or d.stock[i] < d.cost[i] + reserve) {
                d.status = if (d.stock[4] - d.cost[4] < d.reserves[4] * 0.2) -1 else -2;
                return true;
            }
        }
    }
    t.expenses = d.crew + d.depot;
    d.materials = d.depot;
    for (0..5) |i| {
        if (d.mode == 1) d.cost[i] = @max(0, d.cost[i] - d.previous[i]);
        if (d.cost[i] > 0 and d.stock[i] - d.cost[i] < 0.22 * d.reserves[i]) return true;
        t.expenses += d.cost[i] * d.book[i];
        d.materials += d.cost[i] * d.prices[i];
    }
    d.gross = d.goods * t.qty;
    const carrying = d.gross * 0.06 * d.time / 365.2425;
    t.expenses += if (d.mode == 0) d.duration * (0.03 + 0.0002 * t.qty) / d.efficiency + carrying else carrying;
    t.risk = fleet.assess(d.first)[0];
    if (d.mode == 2) t.risk = 1 - (1 - t.risk) * (1 - fleet.assess(d.second)[0]);
    d.result = rules.contract(t.*);
    if (d.result[0] == 0) {
        d.status = -3;
        return true;
    }
    if (d.result[2] > d.budget) {
        d.status = -4;
        return true;
    }
    d.imported = d.result[0] * t.qty * (1 + t.duty);
    d.margin = t.qty * d.result[0] * t.retention * (1 - t.risk) - d.result[2];
    d.status = 1;
    return true;
}
test "a loaded parcel pays only incremental burn and the shipment retains its protected reserves" {
    try std.testing.expectEqual(91, @sizeOf(Dispatch) / 8);
    var data: [91]f64 = @splat(0);
    const d: *Dispatch = @ptrCast(&data);
    d.first.limit = 1;
    d.first.rng = -1;
    d.mode = 1;
    d.terms.qty = 1;
    d.terms.retention = 1;
    d.terms.ask = 1;
    d.terms.grade = 1;
    d.terms.bid = 10;
    d.terms.fixed = -1;
    d.terms.alternative = -1;
    d.cost[1] = 10;
    d.previous[1] = 9;
    d.stock[1] = 4;
    d.reserves[1] = 10;
    d.prices[1] = 2;
    d.budget = 100;
    try std.testing.expect(quote(&data));
    try std.testing.expectEqual(@as(f64, 1), d.status);
    try std.testing.expectEqual(@as(f64, 2), d.materials);
    d.cost[1] = 11;
    try std.testing.expect(quote(&data));
    try std.testing.expectEqual(@as(f64, 0), d.status);
}
