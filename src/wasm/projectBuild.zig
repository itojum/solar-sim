const std = @import("std");

// Same order as engineering.phases and projectBuild.ts.
const Phase = enum(usize) { dome, local, global, orbit, ring, swarm };
const Design = extern struct { months: f64, max: f64, scale: f64 };
pub const Catalog = [6]Design;
const Item = enum(usize) { water, metal, energy, fuel, oxygen, nitrogen, copper, titanium, alloy, cells, solar, rods };
const Bill = struct { Item, f64 };
const Stock = extern struct { quantity: f64, used: f64, inputs: f64, price: f64, reserve: f64, local: f64 };
// At most five payments, in this order: grid expansion, grid upkeep,
// installed modules, atmosphere, new module. Only the first and last
// increase private orders. A skipped payment is distinct from a free one.
pub const Journal = extern struct {
    site: f64,
    balance: f64,
    opening: f64,
    charges: [5]f64,
};
pub const Site = extern struct {
    city: f64,
    colony: f64,
    station: f64,
    unmanned: f64,
    ring: f64,
    blockade: f64,
    evacuating: f64,
    damage: f64,
    population: f64,
    engineers: f64,
    industry: f64,
    base: f64,
    paid: f64,
    solid: f64,
    gravity: f64,
    pressure: f64,
    terraform: f64,
    energy: f64,
    shipbuilding: f64,
    life: f64,
    slips: f64,
    dock: f64,
    orders: f64,
    labor: f64,
    habitat: f64,
    construction: f64,
    force: f64,
    unemployment: f64,
    vacancy: f64,
    wage: f64,
    capital: f64,
    coverage: f64,
    tech: f64,
    au: f64,
    nuclear: f64,
    material: f64,
    maintenance: f64,
    normal_energy: f64,
    yard_rate: f64,
    closed: f64,
    idle: f64,
    arrears: f64,
    cash: f64,
    reinvested: f64,
    private: f64,
    charged: f64,
    invested: f64,
    count: f64,
    works: f64,
    same: f64,
    condition: f64,
    control: f64,
    orbital: f64,
    seats: f64,
    units: f64,
    done: f64,
    spent: f64,
    transport: f64,
    power: f64,
    metal: f64,
    job: f64,
    release: f64,
    released: f64,
    reason: f64,
    completed: f64,
    transfer: f64,
    installed: [6]f64,
    stock: [12]Stock,
    // At most one rod transfer, three grid, three upkeep and four atmospheric inputs.
    lots: [11][2]f64,

    fn consume(s: *Site, id: Item, quantity: f64, investment: bool) void {
        const i = @backingInt(id);
        const r = &s.stock[i];
        r.quantity -= quantity;
        if (i <= @backingInt(Item.fuel)) r.local = r.quantity;
        r.used += quantity;
        if (!investment) {
            r.inputs += quantity;
            s.lots[@intFromFloat(s.count)] = .{ @floatFromInt(i), quantity };
            s.count += 1;
        }
    }
    // No partial deliveries. Check all quantities before checking the account.
    fn pay(s: *Site, journal: ?*Journal, slot: usize, bill: []const Bill, investment: bool) f64 {
        var cost: f64 = 0;
        for (bill) |line| {
            const id, const qty = line;
            const r = s.stock[@backingInt(id)];
            if (r.quantity < qty + 0.14 * r.reserve) return -1;
            cost += qty * r.price;
        }
        if (s.idle != 0 or s.arrears != 0 or s.cash < cost) return -2;
        if (journal) |j| j.charges[slot] = cost;
        s.cash -= cost;
        s.charged = 1;
        if (investment) {
            s.invested = 1;
            s.private += cost;
        }
        s.reinvested += cost;
        for (bill) |line| s.consume(line[0], line[1], investment);
        return cost;
    }
    fn service(s: *Site, journal: ?*Journal) void {
        const n = @max(0.01, s.industry);
        if (s.tech >= 3 and (s.tech < 5 or s.city != 0)) {
            const order = @min(s.stock[@backingInt(Item.rods)].quantity, @max(0, s.normal_energy * 0.0008 - s.nuclear));
            if (order > 0) {
                s.consume(.rods, order, false);
                s.nuclear += order;
            }
        }
        if (s.material < @min(s.tech, 4) and s.maintenance > 0.8) {
            const id: Item = if (s.material == 1) .titanium else if (s.material == 2) .alloy else .copper;
            if (s.pay(journal, 0, &.{ .{ id, 0.002 * n }, .{ .cells, 0.001 * n }, .{ .energy, 0.13 * n } }, true) >= 0) s.material += 1;
        }
        const regular = s.material == 1 or s.pay(journal, 1, &.{ .{ .metal, 0.003 * n * s.material }, .{ .energy, 0.012 * n * s.material }, .{ .cells, 0.00005 * n } }, false) >= 0;
        s.maintenance = @max(0.32, @min(1, s.maintenance + @as(f64, if (regular) 0.04 else -0.01)) * (0.99 + 0.01 * s.paid));
    }
    fn next(s: *const Site, defs: *const Catalog) ?Phase {
        const dome, const local, const global, const orbit, const ring, const swarm = s.installed;
        const ground = s.ring == 0 and s.colony != 0 and s.solid != 0;
        const orbital = s.energy >= 3 and s.shipbuilding >= 3 and (s.ring != 0 or s.slips != 0);
        const atmosphere = ground and local != 0 and s.terraform >= 5 and s.gravity > 1 and s.pressure < 1;
        const advanced = orbital and s.energy == 5 and s.shipbuilding == 5 and s.au < 2;
        if (ground and s.terraform >= 2 and dome < 1) return .dome;
        if (orbital and orbit < 1) return .orbit;
        if (ground and dome != 0 and s.terraform >= 4 and local < 1) return .local;
        if (s.ring != 0 and orbital and s.life >= 4 and ring < 1) return .ring;
        if (atmosphere and global <= local) return .global;
        if (advanced and orbit >= 2 and swarm < orbit) return .swarm;
        if (orbital and orbit < defs[3].max) return .orbit;
        if (ground and s.terraform >= 2 and dome < defs[0].max) return .dome;
        if (ground and dome != 0 and s.terraform >= 4 and local < defs[1].max) return .local;
        if (s.ring != 0 and orbital and s.life >= 4 and ring < defs[4].max) return .ring;
        if (atmosphere and global < defs[2].max) return .global;
        if (advanced and orbit != 0 and swarm < defs[5].max) return .swarm;
        return null;
    }
    fn maintain(s: *Site, journal: ?*Journal) void {
        const dome, const local, const global, const orbit, const ring, const swarm = s.installed;
        const built = dome + local + 2 * global + 2 * orbit + 6 * ring + 10 * swarm;
        if (built != 0) {
            const connected = @max(0, 1 - s.damage);
            const maintenance = s.units * built * connected;
            const success = maintenance > 0 and s.blockade == 0 and s.pay(journal, 2, &.{ .{ .metal, 0.0008 * maintenance }, .{ .energy, 0.003 * maintenance }, .{ .fuel, 0.0001 * maintenance } }, false) >= 0;
            s.condition = @min(1, @max(0, s.condition + if (success) 0.016 * connected - 0.004 else -0.004));
        }
        const active = s.condition * (1 - s.damage);
        s.control = active * (dome * 0.19 + local * 0.72);
        s.orbital = active * s.units * (orbit * 0.12 + swarm * 1.2);
        s.seats = @floor(active * s.units * ring * 350);
        if (global != 0) {
            const q = global * s.units * active;
            s.released = 1;
            s.release = if (q > 0 and s.blockade == 0 and s.pay(journal, 3, &.{ .{ .energy, 0.32 * q }, .{ .water, 0.03 * q }, .{ .oxygen, 0.001 * q }, .{ .nitrogen, 0.002 * q } }, false) >= 0) q else 0;
        }
    }
    fn workRate(s: *const Site) f64 {
        return @import("construction.zig").workRate(s.force, s.unemployment, s.vacancy, s.wage, s.capital, s.coverage);
    }
    fn yard(s: *const Site) bool {
        // The status and damage checks precede this gate. Recheck local
        // stocks here: upkeep may have exhausted fuel or electricity.
        return s.slips != 0 and s.dock != 0 and s.station == 0 and s.population >= 1 and s.paid >= 0.8 and
            s.stock[@backingInt(Item.energy)].local != 0 and s.stock[@backingInt(Item.metal)].local != 0 and
            s.closed == 0 and s.paid * (1 - s.damage) * s.yard_rate * s.labor != 0 and s.orders < s.slips;
    }
    fn build(s: *Site, journal: ?*Journal, defs: *const Catalog) f64 {
        if (s.job == 0) {
            const proposal = s.next(defs) orelse return 0;
            s.job = @floatFromInt(1 + @backingInt(proposal));
        }
        const i: usize = @intFromFloat(s.job - 1);
        const job: Phase = @fromBackingInt(@intCast(i));
        const remote = job == .orbit or job == .ring or job == .swarm;
        if ((job == .global and s.terraform < 5) or (job == .local and s.terraform < 4) or (job == .dome and s.terraform < 2) or
            (remote and (s.shipbuilding < 3 or s.energy < 3)) or (job == .ring and s.life < 4) or (job == .swarm and (s.shipbuilding < 5 or s.energy < 5))) return 1;
        if (s.blockade != 0 or s.unmanned != 0 or s.damage > 0.25 or s.evacuating != 0) return 2;
        if (s.ring == 0 and remote and !s.yard()) return 3;
        if (s.population == 0 or s.engineers == 0) return 4;
        if (s.paid < 0.85 or s.condition < 0.6) return 5;
        const surface = s.installed[0] + 2 * s.installed[1] + 3 * s.installed[2];
        const area = 8 + 4 * s.habitat + @floor(@log2(1 + s.units));
        if (!remote and surface + s.job > area) return 6;
        const def = defs[i];
        const work = @min(s.workRate() * @as(f64, if (s.construction != 0) 0.5 else 1), def.months - s.done);
        const size = s.units * work * def.scale;
        const lift = if (remote) size * (0.006 + 0.001 * s.gravity) else size * 0.002;
        const bill = [_]Bill{ .{ .metal, 0.04 * size }, .{ .energy, 0.18 * size }, .{ .fuel, lift }, .{ .alloy, 0.0007 * size }, if (remote) .{ .solar, 0.0003 * size } else .{ .water, 0.04 * size }, .{ .oxygen, 0.0004 * size }, .{ .nitrogen, 0.0007 * size } };
        const cost = s.pay(journal, 4, if (remote) bill[0..5] else &bill, true);
        if (cost < 0) return if (cost == -1) 7 else 8;
        s.done += work;
        s.spent += cost;
        s.transport += lift;
        s.power += 0.18 * size;
        s.metal += 0.04 * size;
        if (s.done + 1e-8 >= def.months) {
            s.installed[i] += 1;
            s.done = 0;
            s.completed = 1;
            return 10;
        }
        return 9;
    }
};
const width = @sizeOf(Site) / 8;
pub fn close(data: []f64) bool {
    return post(data, null);
}

pub fn post(data: []f64, journals: ?[]Journal) bool {
    if (data.len == 0) return true;
    const start = @sizeOf(Catalog) / 8;
    if (data.len < start or (data.len - start) % width != 0) return false;
    const defs: *const Catalog = @ptrCast(data.ptr);
    const sites: []Site = @ptrCast(data[start..]);
    if (journals) |entries| if (entries.len != sites.len) return false;
    for (sites, 0..) |*s, i| {
        const journal = if (journals) |entries| &entries[i] else null;
        if (journal) |j| j.charges = @splat(-1);
        if (!(s.job >= 0 and s.job <= defs.len and @floor(s.job) == s.job)) return false;
        s.charged = 0;
        s.invested = 0;
        s.count = 0;
        s.released = 0;
        s.completed = 0;
        s.transfer = 0;
        s.service(journal);
        if (s.works == 0) {
            if (s.unmanned != 0 or s.station != 0 or (if (s.city != 0) s.energy < 3 or s.shipbuilding < 3 else s.terraform < 2 and s.energy < 3)) continue;
            s.works = 1;
            s.units = @max(0.05, @sqrt(s.base));
        } else if (s.same == 0) s.transfer = 1;
        s.maintain(journal);
        s.reason = s.build(journal, defs);
    }
    return true;
}

fn fixture(data: []f64) *Site {
    data[0..18].* = .{ 12, 3, 1, 36, 4, 2, 144, 12, 5, 60, 6, 2, 120, 8, 6, 360, 24, 10 };
    const s: *Site = @ptrCast(&data[18]);
    s.colony = 1;
    s.population = 100;
    s.engineers = 1;
    s.industry = 1;
    s.base = 4;
    s.paid = 1;
    s.solid = 1;
    s.gravity = 3.72;
    s.terraform = 5;
    s.energy = 5;
    s.shipbuilding = 5;
    s.life = 5;
    s.coverage = 1;
    s.material = 1;
    s.maintenance = 1;
    s.condition = 1;
    s.cash = 100;
    s.habitat = 1;
    for (&s.stock) |*r| {
        r.price = 1;
        r.local = 100;
        r.quantity = 100;
    }
    return s;
}
test "a new dome is handed over only after full payment" {
    try std.testing.expectEqual(166, width);
    try std.testing.expect(close(&.{}));
    var data: [18 + width]f64 = @splat(0);
    const s = fixture(&data);
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(1, s.job);
    try std.testing.expectEqual(1, s.done);
    try std.testing.expectEqual(2, s.units);
    try std.testing.expectEqual(s.spent, s.private);
    try std.testing.expectEqual(0, s.count);
    const old = s.cash;
    s.done = 11;
    s.stock[@backingInt(Item.nitrogen)].quantity = 0;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(7, s.reason);
    try std.testing.expectEqual(old, s.cash);
    try std.testing.expectEqual(11, s.done);
    s.stock[@backingInt(Item.nitrogen)].quantity = 10;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(10, s.reason);
    try std.testing.expectEqual(1, s.completed);
    try std.testing.expectEqual(1, s.installed[0]);
    try std.testing.expectEqual(0, s.control);
    try std.testing.expect(!close(data[0 .. data.len - 1]));
    s.job = 7;
    try std.testing.expect(!close(&data));
}
test "fuel, radiator, maintenance and releases fit the maximum metered bill" {
    var data: [18 + width]f64 = @splat(0);
    const s = fixture(&data);
    s.tech = 4;
    s.normal_energy = 1000;
    s.works = 1;
    s.units = 1;
    s.installed = .{ 1, 1, 1, 0, 0, 0 };
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(11, s.count);
    try std.testing.expectEqual(2, s.material);
    try std.testing.expectEqual(1, s.release);
    try std.testing.expectEqual(1, s.transfer);
    try std.testing.expectEqual(3, s.job);
    try std.testing.expectEqual(0.8, s.nuclear);
    try std.testing.expectEqual(11, s.lots[0][0]);
    try std.testing.expectEqual(5, s.lots[10][0]);
    try std.testing.expectEqual(0, s.stock[@backingInt(Item.titanium)].inputs);
}
test "an occupied slip delays the next orbit but a ring can build in place" {
    var data: [18 + width]f64 = @splat(0);
    const s = fixture(&data);
    s.dock = 1;
    s.labor = 1;
    s.yard_rate = 1;
    s.slips = 1;
    s.orders = 1;
    s.installed[0] = 1;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(4, s.job);
    try std.testing.expectEqual(3, s.reason);
    s.ring = 1;
    s.done = 59;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(1, s.installed[3]);
    try std.testing.expectEqual(1, s.completed);
}
