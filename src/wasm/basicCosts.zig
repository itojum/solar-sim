const std = @import("std");

const Inputs = struct {
    price: f64,
    materials: f64,
    energy: f64,
    digging: f64,
    machinery: f64,
    factor: f64,
    payroll: ?f64,
    unmanned: bool,
    grade: f64,
    damage: f64,
    maintenance_paid: f64,
    hazard: bool,
    cluster: f64,
    spoilage: f64,
};

// Paid labor already includes time lost to rejects and breakdowns.
// Both basic and processed goods charge that time exactly once.
pub fn unitCost(x: Inputs) ?f64 {
    const labor = if (x.payroll) |rate|
        rate * x.price * x.digging
    else
        x.factor * @as(f64, if (x.unmanned) 0.012 else 0.069) / (1 + 0.18 * (x.grade - 1));
    const maintenance = x.factor * 0.031 * (1 + 2 * x.damage + (1 - x.maintenance_paid));
    const depreciation = x.factor * 0.034 * (1 + 0.05 * (x.grade - 1));
    const processing = x.factor * @as(f64, if (x.hazard) 0.041 else 0.027) * (1 - 0.35 * x.cluster);
    const loss_rate = std.math.clamp((0.025 + 0.16 * x.damage + 0.5 * x.spoilage) / x.machinery, 0, 0.4);
    const direct = x.materials + x.energy + labor + maintenance + depreciation + processing;
    const exposed = if (x.payroll != null) direct - labor else direct;
    const total = direct + exposed * loss_rate / (1 - loss_rate);
    if (!std.math.isFinite(total)) return null;
    return std.math.clamp(total, 0.001, x.price * 1e6);
}

const Item = extern struct { price: f64, hazard: f64, spoilage: f64 };
const Catalogue = extern struct { food: f64, refining: [3]f64, items: [5]Item };
const Line = extern struct {
    digging: f64,
    level: f64,
    grade: f64,
    resource: f64,
    paid: f64,
    payroll: f64,
    base: f64,
    tools: f64,
    expansion: f64,
    pit: f64,
    rate: f64,
    made: f64,

    fn labor(l: Line, s: *const Site) ?f64 {
        if (l.paid == 0) return null;
        if (l.payroll == 0) return 0;
        const available = if (s.power > 0) (1 - s.damage) * s.maintenance else 0;
        const throughput = if (l.tools <= 1) l.tools else 1 + (l.tools - 1) * available;
        const installed = if (s.industry >= 0) s.industry else if (s.unmanned != 0) 100 else @max(0.02, s.population / 1000);
        const lines = 1 + (l.expansion + l.pit / @max(0.02, installed));
        const basis = l.base * throughput * installed * lines * @max(0.1, l.rate);
        return if (basis > 0) l.payroll / basis else 0;
    }
};
const Basket = extern struct { water: f64, power: f64, fuel: f64, fertilizer: f64, rods: f64 };
const Costs = extern struct {
    prices: [3]extern struct { price: f64, freight: f64 },
    unit: Basket,
    freight: Basket,

    fn basket(v: *const [40]f64) Basket {
        return .{ .water = v[0], .power = v[2], .fuel = v[4], .fertilizer = v[20], .rods = v[39] };
    }

    fn read(rows: *[]f64) ?Costs {
        if (rows.len == 0) return null;
        if (rows.*[0] == 0) {
            const width = @sizeOf(Costs) / 8;
            if (rows.len <= width) return null;
            const c: *const Costs = @ptrCast(&rows.*[1]);
            rows.* = rows.*[1 + width ..];
            return c.*;
        }
        if (rows.len < 3) return null;
        const state = @import("state.zig");
        const price = state.row(rows.*[0]) orelse return null;
        const unit = state.row(rows.*[1]) orelse return null;
        const freight = state.row(rows.*[2]) orelse return null;
        rows.* = rows.*[3..];
        var costs: Costs = undefined;
        for ([_]usize{ 0, 2, 4 }, &costs.prices) |i, *entry| entry.* = .{ .price = price[i], .freight = freight[i] };
        costs.unit = basket(unit);
        costs.freight = basket(freight);
        return costs;
    }
};
const Site = extern struct {
    unmanned: f64,
    damage: f64,
    maintenance: f64,
    power: f64,
    population: f64,
    industry: f64,
    solar: f64,
    firm: f64,
    fuel: f64,
    feed: f64,
    reactor: f64,
    water_power: f64,
    farm_water: f64,
    farm_power: f64,
    recovered: f64,
    fertilizer: f64,
    fuel_water: f64,
    fuel_power: f64,
    lines: [5]Line,

    fn calculate(s: *Site, cat: *const Catalogue, c: *const Costs) bool {
        for (&s.lines, cat.items, 0..) |*l, item, i| {
            var materials: f64 = 0;
            var energy: f64 = 0;
            var freight: f64 = 0;
            if (i == 1) {
                for (c.prices, cat.refining, 0..) |p, amount, j| {
                    const qty = amount * l.digging;
                    if (j == 1) energy += p.price * qty else materials += p.price * qty;
                    freight += p.freight * qty;
                }
            } else if (i == 2) {
                const usable = s.solar + s.firm;
                if (usable > 0) {
                    const rods = if (s.feed > 0) 0 else s.reactor * 0.000018;
                    materials = (s.fuel * c.unit.fuel + s.feed * c.unit.water + rods * c.unit.rods) / usable;
                    freight = (s.fuel * c.freight.fuel + s.feed * c.freight.water + rods * c.freight.rods) / usable;
                }
            } else {
                const water = if (i == 0) 0 else if (i == 3) s.farm_water + 0.015 * s.recovered else s.fuel_water;
                const power = if (i == 0) s.water_power else if (i == 3) s.farm_power + 0.04 * s.recovered else s.fuel_power;
                const nutrient = if (i == 3) s.fertilizer * 0.065 / (30 * cat.food) else 0;
                materials = water * c.unit.water + nutrient * c.unit.fertilizer;
                energy = power * c.unit.power;
                freight = water * c.freight.water + power * c.freight.power + nutrient * c.freight.fertilizer;
            }
            const machinery = 1 + 0.055 * (l.level - 1);
            const resource = std.math.clamp(l.resource, 0.3, 2);
            const total = unitCost(.{
                .price = item.price,
                .materials = materials,
                .energy = energy,
                .digging = l.digging,
                .machinery = machinery,
                .factor = item.price * 1.35 * l.digging / (machinery * @sqrt(resource)),
                .payroll = l.labor(s),
                .unmanned = s.unmanned != 0,
                .grade = l.grade,
                .damage = s.damage,
                .maintenance_paid = s.maintenance,
                .hazard = item.hazard != 0,
                .cluster = 0,
                .spoilage = item.spoilage,
            }) orelse return false;
            // Reuse the first three slots as cost, freight and optional last cost.
            l.digging = total;
            l.level = std.math.clamp(freight, 0, total);
            l.grade = if (l.made > 0) total else 0;
        }
        return true;
    }
};

pub fn cost(data: []f64) bool {
    if (data.len == 0) return true;
    const header = @sizeOf(Catalogue) / 8;
    if (data.len <= header) return false;
    const cat: *const Catalogue = @ptrCast(data.ptr);
    const width = @sizeOf(Site) / 8;
    var rows = data[header..];
    while (rows.len > 0) {
        const costs = Costs.read(&rows) orelse return false;
        if (rows.len < width) return false;
        const s: *Site = @ptrCast(rows.ptr);
        if (!s.calculate(cat, &costs)) return false;
        rows = rows[width..];
    }
    return true;
}

test "idle lines keep the previous basic quote and freight is capped at cost" {
    var rows: [19 + 95]f64 = @splat(0);
    const cat: *Catalogue = @ptrCast(&rows);
    cat.food = 1;
    for (&cat.items) |*item| item.price = 1;
    const c: *Costs = @ptrCast(&rows[20]);
    const s: *Site = @ptrCast(&rows[36]);
    s.water_power = 1;
    s.maintenance = 1;
    c.freight.power = 100;
    s.lines[0].made = 1;
    for (&s.lines) |*line| {
        line.digging = 1;
        line.level = 1;
        line.grade = 1;
        line.resource = 1;
        line.paid = 1;
    }
    try std.testing.expect(cost(rows[0..0]));
    try std.testing.expect(!cost(rows[0..112]));
    rows[19] = 8;
    try std.testing.expect(!cost(&rows));
    rows[19] = 0;
    try std.testing.expect(cost(&rows));
    try std.testing.expectApproxEqAbs(1.35 * 0.092 / 0.975, s.lines[0].digging, 1e-14);
    try std.testing.expectEqual(s.lines[0].digging, s.lines[0].level);
    try std.testing.expectEqual(s.lines[0].digging, s.lines[0].grade);
    try std.testing.expectEqual(0, s.lines[1].grade);
}
