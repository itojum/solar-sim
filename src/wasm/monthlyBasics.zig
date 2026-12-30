// Basic services sell the five metered goods using the same producer and
// manifest books as factories. Site meters, not the pooled utility's plant,
// determine how much each seller delivered and still holds.
const std = @import("std");
const economy = @import("economy.zig");
const accounts = @import("factoryAccounts.zig");
const assets = @import("siteUpkeep.zig");
const upkeep = @import("monthlyUpkeep.zig");
const invoice = @import("monthlyInvoices.zig");
const allocation = @import("siteAllocation.zig");
const projects = @import("monthlyProjects.zig");
const reclaim = @import("monthlyReclaim.zig");
const campus = @import("monthlyAcademy.zig");
const Claim = @import("subsidyMonth.zig").Claim;

const Header = extern struct {
    count: f64,
    units: f64,
    service: f64,
    repairs: f64,
    material: f64,
    nutrient: f64,
    maintenance: [5]f64,
    prices: [5]f64,
    per_unit: f64,
};

const Facility = extern struct {
    item: f64,
    first: f64,
    count: f64,
    status: f64, // 0 omitted, 1 packed, 2 sold, 3 sales and expenses
    slot: f64,
    claim: f64,
    label: f64,
    payroll: f64,
    hired: f64,
    weight: f64,
    catalogue: f64,
    reserves: f64,
    allocated: f64,
    invoice: f64,
    loan: f64,
    local: f64,
    cost: f64,
    profit: f64,
    capacity: f64,
    operating: f64,
    collected: f64,
    revenue: f64,
    inventory: f64,
    sold_cost: f64,
    stock_change: f64,
    transit: f64,

    fn book(f: *Facility, h: *const Header, bill: f64) void {
        f.allocated = h.per_unit * f.weight;
        f.invoice = bill;
        const cost = f.operating + f.allocated * @as(f64, if (f.item < 0) 1 else 0.3) + if (f.slot == 3) h.nutrient else 0;
        const unit = @max(0.000001, f.allocated + cost * 0.025);
        const other = cost + f.stock_change - f.payroll - bill;
        f.local = @max(0, other);
        f.cost = cost + @max(0, -other);
        f.profit = f.revenue - f.cost;
        f.reserves = unit * 12 + 3 * f.payroll;
        f.capacity = 36 * unit + 3 * f.payroll;
        f.status = 3;
    }
};

fn index(v: f64, len: usize) ?usize {
    if (!(v >= 0 and v < @as(f64, @floatFromInt(len))) or v != @floor(v)) return null;
    return @intFromFloat(v);
}

const Meter = struct {
    region: *const economy.Region,
    sites: []const f64,
    development: []const f64,
    recycling: []const f64,
    academy: []const f64,

    fn read(m: Meter, x: *accounts.Branch, i: usize) bool {
        const site = if (x.site == -1) 0 else index(x.site, m.sites.len) orelse return false;
        if (m.region.is_district != 0) {
            if (x.site < 0) return false;
            const s = allocation.siteRow(m.sites, site) orelse return false;
            x.stock = s.stock[i];
            x.used = s.used[i];
            x.unpaid = s.unpaid[i];
        } else {
            x.stock = m.region.stock[i];
            x.used = m.region.used[i];
        }
        // Construction material (item 33) is on a different ledger.
        // Electricity passes through projects, recycling and the campus.
        if (i == 2) {
            if (campus.consumption(m.academy, site, .power)) |power| {
                x.stock = power[0];
                x.used = power[1];
                return true;
            }
            if (reclaim.energy(m.recycling, site)) |power| {
                x.stock = power[0];
                x.used = power[1];
                return true;
            }
        }
        if (i != 3) {
            if (projects.result(m.development, site)) |p| {
                const stock = p.stock[if (i == 4) 3 else i];
                x.stock = stock.quantity;
                x.used = stock.used;
            }
        }
        if (i == 1) {
            if (reclaim.receipt(m.recycling, site)) |r| {
                if (r.metal.quantity > 0) x.stock = r.metal.held;
            }
        }
        return true;
    }
};

fn sell(data: []f64, f: *Facility, meter: Meter) bool {
    const first = index(f.first, data.len + 1) orelse return false;
    var tail = data[first..];
    const branches = assets.take(accounts.Branch, &tail, f.count) orelse return false;
    f.operating = if (f.item == -1) f.payroll else 0;
    f.collected = 0;
    f.revenue = 0;
    f.inventory = 0;
    f.sold_cost = 0;
    f.stock_change = 0;
    f.transit = 0;
    for (branches, 0..) |*x, j| {
        const i = index(f.item, 5) orelse return false;
        if (!meter.read(x, i)) return false;
        var manifest: ?*accounts.Manifest = null;
        // Like factoryAccounts the renewal link serves as the manifest
        // offset once line capacity has been read. Basic lines already
        // carry their opening plant size; the TS seller rechecks it.
        if (x.expansion != 0) {
            const start = index(x.expansion, data.len) orelse return false;
            var rest = data[start..];
            const row = &(assets.take(accounts.Manifest, &rest, 1) orelse return false)[0];
            if (row.branch != @as(f64, @floatFromInt(j))) return false;
            manifest = row;
        }
        x.close(f.catalogue, manifest);
        f.operating += x.cost;
        f.collected += x.collected;
        f.revenue += x.revenue;
        f.inventory += x.inventory;
        f.sold_cost += x.sold_cost;
        f.stock_change += x.stock_change;
        f.transit += if (manifest) |m| m.value else x.transit;
    }
    f.status = if (std.math.isFinite(f.operating) and std.math.isFinite(f.revenue)) 2 else 0;
    return true;
}

pub fn run(data: []f64, aid: []f64, region: *const economy.Region, sites: []const f64, invoices: []const f64, maintenance: []f64, development: []const f64, recycling: []const f64, academy: []const f64, material_price: f64, nutrient: f64, loans: []f64) bool {
    if (data.len == 0 or data[0] == 0) return true;
    var rest = data;
    const h = &(assets.take(Header, &rest, 1) orelse return false)[0];
    const firms = assets.take(Facility, &rest, h.count) orelse return false;
    const single = region.is_district == 0;
    var equipment: []const assets.Facility = &.{};
    if (single) {
        const site = &(upkeep.assets(maintenance, 1) orelse return false)[0];
        var weights = upkeep.weights(maintenance, 1) orelse return false;
        _ = assets.take(assets.Factory, &weights, site.assets.factories) orelse return false;
        equipment = assets.take(assets.Facility, &weights, site.assets.equipment) orelse return false;
        h.units = site.spoiled;
        if (reclaim.receipt(recycling, 0)) |r| {
            if (r.metal.quantity > 0 and r.metal.valued != 0) h.prices[1] = r.metal.unit;
        }
    }
    h.repairs = invoice.repairs(invoices) orelse std.math.nan(f64);
    h.material = material_price;
    h.nutrient = nutrient;
    var paid: f64 = 0;
    for (h.maintenance, h.prices) |amount, price| paid += amount * price;
    h.per_unit = (paid * h.service + h.repairs * material_price) / @max(1e-6, h.units);
    const meter = Meter{ .region = region, .sites = sites, .development = development, .recycling = recycling, .academy = academy };
    for (firms, 0..) |*f, j| {
        if (f.status == 0) continue;
        if (f.status != 1 or f.slot != @as(f64, @floatFromInt(j))) return false;
        if (!sell(data, f, meter)) return false;
        if (f.status == 0 or !std.math.isFinite(h.per_unit)) continue;
        if (single) {
            if (j >= equipment.len) continue;
            f.weight = equipment[j].level;
        }
        const bill = invoice.namedBill(invoices, region.dock_count, f.label) orelse continue;
        f.book(h, bill);
        if (f.claim == -1) continue;
        const start = index(f.claim, aid.len) orelse return false;
        var claims = aid[start..];
        const x = &(assets.take(Claim, &claims, 1) orelse return false)[0];
        if (x.slot != f.slot) return false;
        x.revenue = f.revenue;
        x.profit = f.profit;
        if (f.hired != 0) x.reserves = f.reserves;
        if (f.loan != -1 and !x.linkPayroll(loans, f.loan, f.stock_change, f.cost)) return false;
        if (j < 5) {
            x.stock = region.stock[j];
            if (single and f.count == 1) {
                const first = index(f.first, data.len) orelse return false;
                const branch: *const accounts.Branch = @ptrCast(data[first..].ptr);
                x.stock = branch.stock;
            }
        }
    }
    return true;
}

test "metered sales, repair share and invoiced deficit reach the same subsidy claim" {
    try std.testing.expectEqual(17 * 8, @sizeOf(Header));
    try std.testing.expectEqual(26 * 8, @sizeOf(Facility));
    var data: [17 + 26 + 36]f64 = @splat(0);
    const h: *Header = @ptrCast(&data);
    h.count = 1;
    h.service = 0.5;
    h.maintenance[0] = 4;
    h.prices[0] = 2;
    const f: *Facility = @ptrCast(&data[17]);
    f.status = 1;
    f.first = 43;
    f.count = 1;
    f.hired = 1;
    const seller: *accounts.Branch = @ptrCast(&data[43]);
    seller.site = -1;
    seller.made = 10;
    seller.production_cost = 3;
    seller.price = 4;
    var r = std.mem.zeroes(economy.Region);
    r.dock_count = 1;
    r.used[0] = 7;
    r.stock[0] = 3;
    var maintenance: [46 + 57 + 3]f64 = @splat(0);
    maintenance[44] = 1;
    const site = &(upkeep.assets(&maintenance, 1) orelse unreachable)[0];
    site.spoiled = 2;
    site.assets.equipment = 1;
    (upkeep.weights(&maintenance, 1) orelse unreachable)[0] = 1;
    var bills: [93]f64 = @splat(0);
    bills[0] = 2;
    bills[1] = 91;
    bills[6] = 2;
    bills[91] = 40;
    var aid: [21]f64 = @splat(0);
    f.loan = -1;
    try std.testing.expect(!run(data[0..42], &aid, &r, &.{}, &bills, &maintenance, &.{}, &.{}, &.{}, 3, 0, &.{}));
    try std.testing.expect(run(&data, &aid, &r, &.{}, &bills, &maintenance, &.{}, &.{}, &.{}, 3, 0, &.{}));
    try std.testing.expectEqual(3, f.status);
    try std.testing.expectEqual(5, f.allocated);
    try std.testing.expectEqual(9, seller.value);
    try std.testing.expectEqual(0, f.local);
    try std.testing.expectEqual(31, f.cost);
    try std.testing.expectEqual(-3, aid[4]);
    try std.testing.expectEqual((5 + @as(f64, 22.5) * 0.025) * 12, aid[5]);
    try std.testing.expectEqual(28, aid[7]);
    try std.testing.expectEqual(3, aid[13]);

    // A second close, this time profitable but short of cash because
    // three units remain unsold. Replace last month's loss and subsidy
    // in the existing loan application before the shared bank evaluates it.
    var loans: [2 + 12 + 19]f64 = @splat(0);
    loans[0..14].* = .{ 0.2, 1, 5, 0, 0, 0, 100, 0, 0, 0, 0, 0, 0, 0 };
    loans[16] = 9;
    loans[19] = -3;
    loans[20] = 4;
    f.loan = 16;
    f.hired = 0;
    f.status = 1;
    f.catalogue = 1;
    f.payroll = 4;
    seller.payroll = 4;
    seller.basis = 1;
    seller.lines = 1;
    seller.rate = 1;
    seller.digging = 0.1;
    bills[91] = 0;
    aid[5] = 0;
    aid[9] = 4;
    try std.testing.expect(run(&data, &aid, &r, &.{}, &bills, &maintenance, &.{}, &.{}, &.{}, 3, 0, &loans));
    try std.testing.expectEqual(0, loans[16]);
    try std.testing.expectEqual(9, loans[18]);
    try std.testing.expectEqual(5.5, loans[19]);
    try std.testing.expectEqual(28, loans[21]);
    try std.testing.expectEqual(22.5, loans[22]);
    try std.testing.expect(@import("inventoryPayroll.zig").monthly(&loans));
    try std.testing.expectEqual(4, loans[31]);
    try std.testing.expectEqual(1, loans[2]);
}

test "only farms pay for nutrients, infrastructure carries full upkeep" {
    var h = std.mem.zeroes(Header);
    h.per_unit = 10;
    h.nutrient = 2;
    var f = std.mem.zeroes(Facility);
    f.operating = 5;
    f.payroll = 5;
    f.weight = 2;
    f.item = 3;
    f.slot = 3;
    f.book(&h, 2);
    try std.testing.expectEqual(13, f.cost);
    try std.testing.expectEqual(6, f.local);
    f.item = -1;
    f.slot = 6;
    f.book(&h, 2);
    try std.testing.expectEqual(25, f.cost);
    try std.testing.expectEqual(18, f.local);
}
