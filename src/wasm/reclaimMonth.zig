const std = @import("std");

fn initial(price: f64, reference: f64) f64 {
    return if (std.math.isFinite(price) and price > 0) price else reference;
}
pub const Lot = extern struct {
    held: f64,
    target: f64,
    price: f64,
    reference: f64,
    unit: f64,
    embedded: f64,
    freight: f64,
    quantity: f64,
    power: f64,
    valued: f64,

    // The physical receipt is already in inventory. Match the subtraction
    // and the two distinct dilution formulas used on older freight lots.
    fn value(l: *Lot, s: *Site, cost: f64, metal: bool) void {
        if (!std.math.isFinite(l.quantity) or !std.math.isFinite(cost) or cost < 0) return;
        const unit = cost / l.quantity;
        if (!std.math.isFinite(unit)) return;
        if (s.has_cost == 0) l.unit = initial(l.price, l.reference);
        if (s.has_embedded == 0) l.embedded = @min(l.unit, l.freight);
        const previous = @max(0, l.held - l.quantity);
        const volume = previous + l.quantity;
        const share = l.quantity / volume;
        if (metal) {
            s.share = s.share * (1 - share) + 0;
            s.net = s.net * (1 - share) + 0;
        }
        l.unit = l.unit * (1 - share) + unit * share;
        l.embedded = l.embedded * (1 - share) + 0 / volume;
        l.freight = (previous * l.freight + 0) / volume;
        l.valued = 1;
    }
};
pub const Site = extern struct {
    retired: f64,
    eligible: f64,
    colony: f64,
    metal_target: f64,
    reserve: f64,
    stock: f64,
    energy: f64,
    used: f64,
    inputs: f64,
    workers: f64,
    rate: f64,
    trained: f64,
    strike: f64,
    wage: f64,
    stopped: f64,
    navigation: f64,
    made: f64,
    available: f64,
    price: f64,
    reference: f64,
    has_cost: f64,
    has_embedded: f64,
    grade: f64,
    share: f64,
    net: f64,
    consumed: f64,
    sorted: f64,
    shifts: f64,
    cost: f64,
    proceeds: f64,
    copper: Lot,
    resin: Lot,
    metal: Lot,

    fn consume(s: *Site, l: *Lot, q: f64, kwh: f64) void {
        l.quantity = q;
        l.power = q * kwh;
        s.stock -= l.power;
        s.energy = s.stock;
        s.used += l.power;
        s.inputs += l.power;
        s.consumed = 1;
    }

    fn recover(s: *Site, l: *Lot, q: f64, kwh: f64, work: f64, resin: bool) void {
        if (!(q > 0)) return;
        s.consume(l, q, kwh);
        if (resin) {
            const held = @max(0, l.held);
            s.grade = if (held > 0) s.grade + (0.82 - s.grade) * (q / (held + q)) else 0.82;
        }
        l.held += q;
        l.value(s, l.power * s.price + work * q * s.wage, false);
    }
    fn sort(s: *Site) void {
        if (s.colony == 0 or s.workers == 0 or s.stopped != 0 or !(s.rate > 0) or s.navigation < 2) return;
        const idle = @max(0, 1 - s.made / @max(1e-9, s.available));
        const labor = @min(s.workers, s.trained) * idle * (1 - s.strike) * @min(1, s.rate);
        if (!(labor > 0)) return;
        const copper = @min(s.retired * 0.008, @max(0, s.copper.target - s.copper.held));
        const resin = @min(s.retired * 0.1, @max(0, s.resin.target - s.resin.held));
        if (!(copper + resin > 0)) return;
        const energy = copper * 2 + resin * 0.8;
        const shifts = copper * 0.1 + resin * 0.04;
        const cost = energy * s.price + shifts * s.wage;
        const proceeds = copper * s.copper.price + resin * s.resin.price * 0.82;
        if (!(proceeds > cost)) return;
        const rate = @min(1, labor / shifts, (s.stock - s.reserve * 0.45) / energy);
        if (!(rate > 0)) return;
        s.recover(&s.copper, copper * rate, 2, 0.1, false);
        s.recover(&s.resin, resin * rate, 0.8, 0.04, true);
        s.sorted = 1;
        s.shifts = shifts * rate;
        s.cost = cost * rate;
        s.proceeds = proceeds * rate;
    }
    pub fn reclaim(s: *Site) void {
        if (s.eligible == 0 or !(s.retired > 0)) return;
        s.sort();
        const recovery: f64 = 0.27 * 0.88 * 0.5;
        const metal = @min(s.retired * recovery, s.metal_target - s.metal.held, (s.stock - 0.1 * s.reserve) / 0.4);
        if (!(metal > 0)) return;
        s.consume(&s.metal, metal, 0.4);
        s.metal.held += metal;
        const price = if (s.has_cost == 0 and (s.copper.valued != 0 or s.resin.valued != 0)) initial(s.price, s.reference) else s.price;
        s.metal.value(s, s.metal.power * price, true);
    }
};
pub fn close(data: []f64) bool {
    if (data.len % (@sizeOf(Site) / 8) != 0) return false;
    const sites: []Site = @ptrCast(data);
    for (sites) |*s| s.reclaim();
    return true;
}

test "sorting uses the protected tranche before basic metal recovery" {
    try std.testing.expectEqual(60, @sizeOf(Site) / 8);
    var data: [60]f64 = @splat(0);
    const s: *Site = @ptrCast(&data);
    s.eligible = 1;
    s.colony = 1;
    s.retired = 100;
    s.metal_target = 100;
    s.reserve = 10;
    s.stock = 9.3;
    s.workers = 1;
    s.rate = 1;
    s.trained = 1;
    s.navigation = 2;
    s.copper.target = 100;
    s.resin.target = 100;
    s.copper.price = 10;
    s.resin.price = 10;
    s.price = 1;
    try std.testing.expect(close(data[0..0]));
    try std.testing.expect(!close(data[0..59]));
    try std.testing.expect(close(&data));
    try std.testing.expectApproxEqAbs(@as(f64, 0.4), s.copper.quantity, 1e-12);
    try std.testing.expectApproxEqAbs(@as(f64, 5), s.resin.quantity, 1e-12);
    try std.testing.expectEqual(0.82, s.grade);
    try std.testing.expectApproxEqAbs(@as(f64, 1), s.energy, 1e-12);
    try std.testing.expectEqual(s.inputs, s.used);
}
