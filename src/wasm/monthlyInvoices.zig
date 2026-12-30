// Material invoices are independent per site, even in a pooled market.
// Reuse the allocation journal, renewed asset weights and project receipts
// while all of them are still in the same closeMarkets call.
const std = @import("std");
const economy = @import("economy.zig");
const allocation = @import("siteAllocation.zig");
const register = @import("siteUpkeep.zig");
const upkeep = @import("monthlyUpkeep.zig");
const projects = @import("monthlyProjects.zig");
const reclaim = @import("monthlyReclaim.zig");

const Row = extern struct {
    state: f64,
    offset: f64,
    prefix_words: f64,
    journal_words: f64,
    count: f64,
    home: f64,
    repairs: f64,
    digging: f64,
    refining: f64,
    farm_water: f64,
    fuel_water: f64,
    water_power: f64,
    farm_power: f64,
    fuel_power: f64,
    solar: f64,
    firm: f64,
    feed: f64,
    fuel: f64,
    price: [5]f64,
    maintenance: [5]f64,
    made: [5]f64,
    prefix: [18]f64,
    items: [40]f64,
};
const width = @sizeOf(Row) / 8;

// A district retains the independent local invoices until TS accepts the
// projects on every site. Household dome costs never enter the firm book.
const Summary = extern struct {
    state: f64,
    slots: f64,
    dome: f64,
    repairs: f64,
    count: f64,
    items: [40]f64,
};
const Group = struct {
    summary: *Summary,
    homes: []f64,
    bills: []f64,
    order: []f64,
    count: usize = 0,
    complete: bool = true,

    fn open(rest: *[]f64, sites: usize) ?Group {
        const h = &(register.take(Summary, rest, 1) orelse return null)[0];
        if (h.state != 3) return null;
        const homes = register.take(f64, rest, @floatFromInt(sites)) orelse return null;
        const bills = register.take(f64, rest, h.slots) orelse return null;
        const order = register.take(f64, rest, h.slots) orelse return null;
        @memset(bills, std.math.nan(f64));
        @memset(&h.items, 0);
        @memset(homes, 0);
        h.repairs = 0;
        return .{ .summary = h, .homes = homes, .bills = bills, .order = order };
    }

    fn add(g: *Group, site: usize, invoice: *const Invoice, links: []const f64) bool {
        const r = invoice.row;
        g.summary.repairs += r.repairs;
        for (5..40) |i| g.summary.items[i] += r.items[i];
        for (invoice.order[0..invoice.count]) |name| {
            const local: usize = @intFromFloat(name);
            const id = index(links[local], g.bills.len) orelse return false;
            const amount = invoice.bills[local];
            if (links[local] == g.summary.dome) {
                g.homes[site] = amount;
                continue;
            }
            if (std.math.isNan(g.bills[id])) {
                g.order[g.count] = links[local];
                g.count += 1;
                g.bills[id] = 0;
            }
            g.bills[id] += amount;
            if (!std.math.isFinite(g.bills[id])) return false;
        }
        return true;
    }
};

pub fn factoryBill(data: []const f64, i: usize) ?f64 {
    if (i < 5 or i >= 40 or data.len < width) return null;
    if (data[0] == 4) {
        const group: *const Summary = @ptrCast(data.ptr);
        return group.items[i];
    }
    if (data[0] != 2) return null;
    const site: *const Row = @ptrCast(data.ptr);
    return site.items[i];
}

pub fn repairs(data: []const f64) ?f64 {
    if (data.len < width) return null;
    if (data[0] == 4) {
        const group: *const Summary = @ptrCast(data.ptr);
        return group.repairs;
    }
    if (data[0] != 2) return null;
    const site: *const Row = @ptrCast(data.ptr);
    return site.repairs;
}

// Named charges use a contiguous table followed by the same number of
// posting-order slots. Missing charges in a complete table are zero.
pub fn namedBill(data: []const f64, sites: f64, label: f64) ?f64 {
    if (data.len < width) return null;
    var bills: []const f64 = undefined;
    if (data[0] == 4) {
        const group: *const Summary = @ptrCast(data.ptr);
        const header = @sizeOf(Summary) / 8;
        const n = index(sites, data.len - header + 1) orelse return null;
        const start = header + n;
        const length = index(group.slots, (data.len - start) / 2 + 1) orelse return null;
        bills = data[start..][0..length];
    } else if (data[0] == 2) {
        const row: *const Row = @ptrCast(data.ptr);
        const start = index(row.offset, data.len) orelse return null;
        bills = data[start..][0 .. (data.len - start) / 2];
    } else return null;
    const amount = bills[index(label, bills.len) orelse return null];
    return if (std.math.isNan(amount)) 0 else amount;
}

fn index(value: f64, limit: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(limit)) and @floor(value) == value)) return null;
    return @intFromFloat(value);
}

const Invoice = struct {
    row: *Row,
    opening: *const [40]f64,
    next: *const [40]f64,
    service: f64,
    units: f64,
    factories: []const register.Factory,
    equipment: []const register.Facility,
    plants: []const f64,
    names: []const f64,
    bills: []f64,
    order: []f64,
    count: usize = 0,

    fn price(self: *const Invoice, item: usize) f64 {
        if (item < 5) return self.row.price[item];
        const old = self.opening[item];
        return if (old == 0 or std.math.isNan(old)) self.next[item] else old;
    }

    // Utility names, housing and the yard can alias an equipment slot.
    // Record even a zero charge on first appearance, as in materialBills.
    fn charge(self: *Invoice, id: usize, cost: f64) void {
        if (std.math.isNan(self.bills[id])) {
            self.order[self.count] = @floatFromInt(id);
            self.count += 1;
            self.bills[id] = 0;
        }
        const total = self.bills[id] + cost;
        // A malformed non-finite receipt must not turn a used slot back
        // into the never-posted sentinel and overflow the order column.
        if (!std.math.isFinite(total)) {
            self.row.state = 0;
            return;
        }
        self.bills[id] = total;
    }

    fn split(self: *Invoice, quantity: f64, rate: f64) void {
        if (!(quantity > 0)) return;
        const unit = quantity / self.units;
        var left = quantity;
        // The quote sums factories first. The invoice pays equipment first.
        for (self.equipment, self.names) |e, name| {
            if (e.level == 0) continue;
            const share = unit * e.level;
            self.charge(@intFromFloat(name), share * rate);
            left -= share;
        }
        for (self.factories, self.plants) |f, out| {
            const share = unit * f.size;
            if (out >= 5) {
                self.row.items[@intFromFloat(out)] += share * rate;
            } else self.charge(@intFromFloat(-1 - out), share * rate);
            left -= share;
        }
        self.charge(@intFromFloat(self.row.home), @max(0, left) * rate);
    }

    fn metered(self: *Invoice, item: usize, total: f64, rate: f64) void {
        const r = self.row;
        const amount = @min(total, r.maintenance[item] * self.service);
        self.split(amount, rate);
        const usable = r.solar + r.firm;
        var need: [5]f64 = @splat(0);
        switch (item) {
            0 => {
                need[1] = 0.012 * r.digging * r.made[1];
                need[3] = r.farm_water * r.made[3];
                need[4] = r.fuel_water * r.made[4];
                if (usable > 0) need[2] = (r.feed / usable) * r.made[2];
            },
            2 => {
                need[1] = r.refining * r.made[1];
                need[0] = r.water_power * r.made[0];
                need[3] = r.farm_power * r.made[3];
                need[4] = r.fuel_power * r.made[4];
            },
            4 => {
                need[1] = 0.008 * r.digging * r.made[1];
                if (usable > 0) need[2] = (r.fuel / usable) * r.made[2];
            },
            else => {},
        }
        var sum: f64 = 0;
        for (need) |n| sum += n;
        const rest = total - amount;
        if (!(sum > 0)) return self.charge(1, rest * rate);
        for (need, 0..) |n, i| {
            if (n != 0) self.charge(i, ((rest * n) / sum) * rate);
        }
    }

    fn post(self: *Invoice, out: usize, item: usize, quantity: f64) void {
        self.row.journal_words += 3;
        const rate = self.price(item);
        if (out == 1 and item < 5) {
            self.metered(item, quantity, rate);
        } else if (out >= 5) {
            self.row.items[out] += quantity * rate;
        } else self.charge(out, quantity * rate);
    }

    fn journal(self: *Invoice, words: []const f64) bool {
        if (words.len % 3 != 0) return false;
        const lots: []const [3]f64 = @ptrCast(words);
        for (lots) |lot| {
            const out = index(lot[0], 40) orelse return false;
            const item = index(lot[1], 40) orelse return false;
            self.post(out, item, lot[2]);
        }
        return true;
    }

    fn standalone(self: *Invoice, region: *const economy.Region, entries: []const economy.Pair, first_pair: usize) bool {
        const n = index(self.row.prefix_words, self.row.prefix.len + 1) orelse return false;
        if (!self.journal(self.row.prefix[0..n])) return false;
        var cursor = first_pair;
        // The last recipe is emergency oxygen. It follows the regular
        // production lots even when plant 5 also made oxygen for sale.
        for (5..41) |i| {
            const end = index(if (i == 40) region.dock_start else region.recipe_end[i], entries.len + 1) orelse return false;
            if (end < cursor) return false;
            const made = if (i == 40) region.emergency_made else region.made[i];
            if (made > 0) {
                for (entries[cursor..end]) |pair| {
                    const item = index(pair.key, 40) orelse return false;
                    self.post(if (i == 40) 5 else i, item, pair.value * made);
                }
            }
            cursor = end;
        }
        if (region.purchased[20] > 0) self.post(3, 20, region.purchased[20]);
        return true;
    }

    fn finish(self: *Invoice, j: usize, development: []const f64, recycling: []const f64) bool {
        if (projects.result(development, j)) |p| {
            const n = index(p.count, p.lots.len + 1) orelse return false;
            for (p.lots[0..n]) |lot| {
                const item = index(lot[0], projects.ids.len) orelse return false;
                self.post(2, projects.ids[item], lot[1]);
            }
        }
        if (reclaim.receipt(recycling, j)) |s| {
            if (s.copper.quantity > 0) self.post(9, 2, s.copper.power);
            if (s.resin.quantity > 0) self.post(18, 2, s.resin.power);
            // Metal recovery is another metered power lot, not a direct
            // charge to the metal producer.
            if (s.metal.quantity > 0) self.post(1, 2, s.metal.power);
        }
        self.split(self.row.repairs, self.price(33));
        if (self.row.state == 0) return false;
        self.row.count = @floatFromInt(self.count);
        self.row.state = 2;
        return true;
    }
};

pub fn run(data: []f64, region: *const economy.Region, sites: []const f64, maintenance: []f64, development: []const f64, recycling: []const f64, entries: []const economy.Pair, first_pair: usize, next: *const [40]f64) bool {
    const count = index(region.dock_count, data.len / width + 1) orelse return false;
    const pooled = region.is_district != 0;
    if (count == 0 or (!pooled and count != 1)) return false;
    var rest = data;
    var group = if (pooled) (Group.open(&rest, count) orelse return false) else null;
    const rows = register.take(Row, &rest, region.dock_count) orelse return false;
    const assets = upkeep.assets(maintenance, count) orelse return false;
    var weights = upkeep.weights(maintenance, count) orelse return false;
    const stores = if (pooled) (allocation.stores(sites, count) orelse return false) else null;
    var journal = if (pooled) (allocation.journalWords(sites, count) orelse return false) else sites;
    for (rows, assets, 0..) |*r, *s, j| {
        const factories = register.take(register.Factory, &weights, s.assets.factories) orelse return false;
        const equipment = register.take(register.Facility, &weights, s.assets.equipment) orelse return false;
        const plants = register.take(f64, &rest, s.assets.factories) orelse return false;
        const names = register.take(f64, &rest, s.assets.equipment) orelse return false;
        const n = 6 + plants.len + names.len;
        const size = if (pooled) 3 * n else 2 * n;
        if (size > rest.len) return false;
        r.offset = @floatFromInt(data.len - rest.len);
        const bills = rest[0..n];
        const order = rest[n .. 2 * n];
        const links = rest[2 * n .. size];
        rest = rest[size..];
        const words = if (stores) |local| (index(local[j].words, journal.len + 1) orelse return false) else 0;
        const lots = journal[0..words];
        journal = journal[words..];
        if (r.state == 0) {
            if (group) |*g| g.complete = false;
            continue;
        }
        if (r.state != 1 or index(r.home, n) == null) return false;
        for (names) |name| if (index(name, n) == null) return false;
        for (plants) |out| {
            if (out >= 5) {
                if (index(out, 40) == null) return false;
            } else if (index(-1 - out, n) == null) return false;
        }
        @memset(bills, std.math.nan(f64));
        @memset(&r.items, 0);
        r.repairs = s.drawn;
        r.journal_words = 0;
        var invoice = Invoice{
            .row = r,
            .opening = &region.price,
            .next = next,
            .service = s.service,
            .units = @max(1e-9, s.spoiled),
            .factories = factories,
            .equipment = equipment,
            .plants = plants,
            .names = names,
            .bills = bills,
            .order = order,
        };
        if (pooled) {
            if (!invoice.journal(lots)) return false;
        } else if (!invoice.standalone(region, entries, first_pair)) return false;
        if (!invoice.finish(j, development, recycling)) return false;
        if (group) |*g| if (!g.add(j, &invoice, links)) return false;
    }
    if (group) |*g| {
        g.summary.state = if (g.complete) 4 else 0;
        g.summary.count = @floatFromInt(g.count);
    }
    return rest.len == 0 and weights.len == 0;
}

test "monthly invoices preserve meter, regular recipe, emergency oxygen, fertilizer and repair order" {
    try std.testing.expectEqual(91, width);
    try std.testing.expectEqual(51 * 8, @offsetOf(Row, "items"));
    var data: [width + 12 + 3 * 2]f64 = @splat(0);
    const r: *Row = @ptrCast(&data);
    r.state = 1;
    r.home = 3;
    r.price[2] = 2;
    r.prefix_words = 6;
    r.prefix[0..6].* = .{ 1, 2, 6, 5, 2, 1 };
    r.maintenance[2] = 4;
    r.refining = 1;
    r.water_power = 2;
    r.made[0] = 1;
    r.made[1] = 2;
    data[width] = 5;
    data[width + 1] = 4;
    var maintenance: [46 + 57 + 4 + 3]f64 = @splat(0);
    maintenance[44] = 1;
    const s = &(upkeep.assets(&maintenance, 1) orelse unreachable)[0];
    s.service = 0.5;
    s.drawn = 4;
    s.spoiled = 4;
    s.assets.factories = 1;
    s.assets.equipment = 1;
    const weights = upkeep.weights(&maintenance, 1) orelse unreachable;
    weights[0] = 2;
    weights[4] = 1;
    var region = std.mem.zeroes(economy.Region);
    region.dock_count = 1;
    region.dock_start = 3;
    region.made[5] = 3;
    @memset(region.recipe_end[5..], 2);
    region.emergency_made = 4;
    region.purchased[20] = 2;
    region.price[20] = 3;
    var next: [40]f64 = @splat(0);
    next[33] = 5;
    const entries = [_]economy.Pair{ .{ .key = 2, .value = 100 }, .{ .key = 2, .value = 2 }, .{ .key = 2, .value = 3 } };
    try std.testing.expect(!run(data[0 .. data.len - 1], &region, &.{}, &maintenance, &.{}, &.{}, &entries, 1, &next));
    try std.testing.expect(run(&data, &region, &.{}, &maintenance, &.{}, &.{}, &entries, 1, &next));
    try std.testing.expectEqual(2, r.state);
    try std.testing.expectEqual(15, r.journal_words);
    try std.testing.expectEqual(4, r.count);
    try std.testing.expectEqual(2 + 2 + 12 + 24 + 10, r.items[5]);
    const bills = data[width + 2 ..];
    try std.testing.expectEqualSlices(f64, &.{ 4, 3, 0, 1 }, bills[8..12]);
    try std.testing.expectEqual(6, bills[4]);
    try std.testing.expectEqual(6, namedBill(&data, 1, 4).?);
    try std.testing.expectEqual(0, namedBill(&data, 1, 2).?);
    try std.testing.expect(namedBill(&data, 1, 8) == null);
    try std.testing.expectEqual(12, bills[3]);
    try std.testing.expectEqual(4, bills[0]);
    try std.testing.expectEqual(4, bills[1]);
    r.state = 1;
    r.price[2] = std.math.nan(f64);
    try std.testing.expect(!run(&data, &region, &.{}, &maintenance, &.{}, &.{}, &entries, 1, &next));
}

test "monthly invoices finish each local book before pooling and exclude dome payments" {
    try std.testing.expectEqual(45 * 8, @sizeOf(Summary));
    var data: [width]f64 = @splat(0);
    data[0..3].* = .{ 3, 4, 2 };
    var rest: []f64 = &data;
    var group = Group.open(&rest, 2) orelse unreachable;
    var row = std.mem.zeroes(Row);
    var local: [3]f64 = .{ 1, 3, 4 };
    var order: [3]f64 = .{ 1, 2, 0 };
    var bill = Invoice{
        .row = &row,
        .opening = &row.items,
        .next = &row.items,
        .service = 0,
        .units = 0,
        .factories = &.{},
        .equipment = &.{},
        .plants = &.{},
        .names = &.{},
        .bills = &local,
        .order = &order,
        .count = 3,
    };
    row.repairs = 2;
    row.items[39] = 7;
    try std.testing.expect(group.add(0, &bill, &.{ 2, 0, 3 }));
    row.repairs = 3;
    row.items[39] = 2;
    try std.testing.expect(group.add(1, &bill, &.{ 0, 2, 1 }));
    try std.testing.expectEqual(5, group.summary.repairs);
    try std.testing.expectEqualSlices(f64, &.{ 0, 3, 1 }, group.order[0..3]);
    try std.testing.expectEqualSlices(f64, &.{ 1, 3 }, group.homes);
    try std.testing.expectEqual(4, group.bills[0]);
    try std.testing.expectEqual(4, group.bills[1]);
    try std.testing.expect(std.math.isNan(group.bills[2]));
    try std.testing.expect(factoryBill(&data, 39) == null);
    group.summary.state = 4;
    try std.testing.expectEqual(9, factoryBill(&data, 39).?);
    try std.testing.expectEqual(4, namedBill(&data, 2, 0).?);
    try std.testing.expectEqual(0, namedBill(&data, 2, 2).?);
    try std.testing.expect(namedBill(&data, 2, 4) == null);
}
