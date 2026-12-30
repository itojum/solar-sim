const std = @import("std");
const economy = @import("economy.zig");
const pricing = @import("market-settlement.zig");
const Column = [40]f64;

// The shared monthly pass appends this block. Replays keep their original ABI.
const Market = extern struct {
    region: economy.Region,
    public: Column,
    retail: Column,
    domestic: Column,
    netback: Column,
    filled: Column,
    next: Column,
    active: f64,
    rivals: f64,
    robot_bid: f64,
    customers: f64,
    goods: f64,
    unmanned: f64,
    cycles: f64,
    reserve: f64,
    returned: f64,
    industry: f64,
    household: f64,
    civil: f64,
    defense: f64,
    essential: f64,
    total: f64,
    durable: f64,
    nutrient: f64,
    oxygen: f64,
    coverage: f64,
    welfare: f64,
    renewal: pricing.Renewal,
    sources: [5]f64,
    opening: Column,
    expand_orders: f64,
    basic_demand: [5]f64,
    sections: [25]f64,
};

export fn marketSize() usize {
    return @sizeOf(Market);
}

fn take(remaining: *[]f64, length: f64) ?[]f64 {
    if (!(length >= 0 and length <= @as(f64, @floatFromInt(remaining.len))) or @floor(length) != length) return null;
    const n: usize = @intFromFloat(length);
    const data = remaining.*[0..n];
    remaining.* = remaining.*[n..];
    return data;
}

fn trailer(remaining: *[]f64, length: f64) ?[]f64 {
    if (!(length >= 0 and length <= @as(f64, @floatFromInt(remaining.len))) or @floor(length) != length) return null;
    const start = remaining.len - @as(usize, @intFromFloat(length));
    const result = remaining.*[start..];
    remaining.* = remaining.*[0..start];
    return result;
}

// One entry for all regions. The fixed reservation keeps the recipe table at
// a stable address while the TS host fills the variable rows in region order.
export fn closeMarkets(count: u32, pairs: u32, stride: u32, reserved: u32, used: u32) bool {
    if (comptime @import("builtin").is_test) return false;
    // The production-only reference shares the entry, but has no market rows.
    if (stride == @sizeOf(economy.Region)) return reserved == 0 and used == 0 and economy.closeMonth(count, pairs);
    if (stride != @sizeOf(Market)) return false;
    const start = economy.productionBuffer();
    const sections = start + @as(u64, count) * @sizeOf(Market);
    const end = sections + @as(u64, reserved) * 8;
    if (used > reserved or end > std.math.maxInt(usize) or end + @as(u64, pairs) * @sizeOf(economy.Pair) > @as(u64, @wasmMemorySize(0)) * 65536) return false;
    const rows: [*]f64 = @ptrFromInt(@as(usize, @intCast(sections)));
    var remaining = rows[0..used];
    const markets: [*]Market = @ptrFromInt(start);
    const entries: [*]economy.Pair = @ptrFromInt(@as(usize, @intCast(end)));
    // World ledgers precede all local sections. Ore depletion and
    // atmospheric release are aggregated in the world's original order.
    const global = if (count > 0 and used != 0) take(&remaining, markets[0].sections[13]) orelse return false else remaining[0..0];
    const finance = if (count > 0 and used != 0) take(&remaining, markets[0].sections[18]) orelse return false else remaining[0..0];
    const tariffs = if (count > 0 and used != 0) take(&remaining, markets[0].sections[20]) orelse return false else remaining[0..0];
    const agreements = if (count > 0 and used != 0) trailer(&remaining, markets[0].sections[22]) orelse return false else remaining[0..0];
    const payment_data = if (count > 0 and used != 0) trailer(&remaining, markets[0].sections[19]) orelse return false else remaining[0..0];
    const Payments = @import("monthlyPayments.zig").Book;
    var payments: ?Payments = if (payment_data.len > 0) Payments.open(payment_data) orelse return false else null;
    const scratch = remaining;
    var cursor: usize = 0;
    for (markets[0..count], 0..) |*m, index| {
        if (m.active != 0 and m.sources[0] != 0) {
            const source = @import("state.zig").row;
            m.opening = (source(m.sources[0]) orelse return false).*;
            m.region.stock = m.opening;
            m.region.price = (source(m.sources[1]) orelse return false).*;
            m.region.unit_cost = (source(m.sources[2]) orelse return false).*;
            m.region.embedded = (source(m.sources[3]) orelse return false).*;
            m.region.freight = (source(m.sources[4]) orelse return false).*;
        }
        const basic = if (m.active != 0 and m.expand_orders != 0) &m.basic_demand else null;
        const first_pair = cursor;
        if (!economy.closeRegion(&m.region, entries[0..pairs], &cursor, m.active != 0, basic)) return false;
        if (m.active != 0 and !settle(m)) return false;
        if (used != 0) {
            if (m.active == 0) return false;
            const grade = take(&remaining, m.sections[0]) orelse return false;
            const sites = take(&remaining, m.sections[1]) orelse return false;
            const learning = take(&remaining, m.sections[2]) orelse return false;
            if (!@import("lotGrade.zig").run(&m.region, grade)) return false;
            if (m.region.is_district != 0) {
                if (!@import("siteAllocation.zig").run(&m.region, sites, entries[0..pairs], first_pair)) return false;
            } else if (sites.len != 0) return false;
            if (learning.len != @as(usize, @intFromFloat(m.region.dock_count)) * @import("clusterLearning.zig").site_words) return false;
            if (!@import("clusterLearning.zig").run(&m.region, learning, entries[0..pairs], first_pair, sites)) return false;
            const renewal = take(&remaining, m.sections[3]) orelse return false;
            const upkeep = take(&remaining, m.sections[4]) orelse return false;
            const housing = take(&remaining, m.sections[5]) orelse return false;
            const development = take(&remaining, m.sections[6]) orelse return false;
            const recycling = take(&remaining, m.sections[7]) orelse return false;
            const academy = take(&remaining, m.sections[8]) orelse return false;
            const jobs = take(&remaining, m.sections[9]) orelse return false;
            const reserve = if (jobs.len == 0) 0 else 4 * @as(usize, @intFromFloat(m.region.dock_count));
            if (jobs.len != 0 and jobs.len <= reserve) return false;
            const work = jobs[0 .. jobs.len - reserve];
            const warehouses = jobs[work.len..];
            const invoices = take(&remaining, m.sections[10]) orelse return false;
            const review = take(&remaining, m.sections[11]) orelse return false;
            const residents = take(&remaining, m.sections[14]) orelse return false;
            const branches = take(&remaining, m.sections[15]) orelse return false;
            const ports = take(&remaining, m.sections[16]) orelse return false;
            const population = take(&remaining, m.sections[17]) orelse return false;
            const basics = take(&remaining, m.sections[21]) orelse return false;
            const capital = take(&remaining, m.sections[23]) orelse return false;
            const works = take(&remaining, m.sections[24]) orelse return false;
            const links = take(&remaining, m.sections[12]) orelse return false;
            if (index != 0 and (m.sections[13] != 0 or m.sections[18] != 0 or m.sections[19] != 0 or m.sections[20] != 0 or m.sections[22] != 0)) return false;
            if ((links.len == 0) != (global.len == 0)) return false;
            // Isolated manufacture has no site close. A world close consumes
            // the actual delivered equipment before quoting any repair.
            if (renewal.len != 0) {
                const bill = m.renewal;
                if (!@import("monthlyRenewal.zig").run(renewal, bill.factory, bill.network, bill.routine, m.filled[26])) return false;
            }
            if (upkeep.len != 0) {
                if (renewal.len == 0) return false;
                if (!@import("monthlyUpkeep.zig").run(upkeep, &m.region, sites, renewal, m.civil, m.next[33])) return false;
                if (!@import("construction.zig").quote(work)) return false;
                const price = if (m.region.price[33] != 0) m.region.price[33] else m.next[33];
                if (!@import("monthlyWorks.zig").run(works, warehouses, upkeep, work, renewal, price)) return false;
                if (!@import("monthlyCapital.zig").run(capital, work, renewal, warehouses, price)) return false;
                if (housing.len != 0 and !@import("monthlyHousing.zig").run(housing, &m.region, upkeep, m.next[33], work.len != 0)) return false;
                if (warehouses.len != 0 and !@import("monthlyCapital.zig").warehouses(warehouses, upkeep, capital, housing)) return false;
                if (development.len != 0 and !@import("monthlyProjects.zig").run(development, &m.region, sites, renewal, upkeep)) return false;
                if (recycling.len != 0 and !@import("monthlyReclaim.zig").run(recycling, &m.region, sites, development, &m.next, grade)) return false;
                if (academy.len != 0 and !@import("monthlyAcademy.zig").run(academy, &m.region, sites, development, recycling, upkeep, m.next[24])) return false;
                if (invoices.len != 0 and !@import("monthlyInvoices.zig").run(invoices, &m.region, sites, upkeep, development, recycling, entries[0..pairs], first_pair, &m.next)) return false;
                if (review.len != 0 and !@import("monthlyReview.zig").run(review, &m.region, entries[0..pairs], first_pair, &m.next, renewal, sites, invoices, upkeep, development, .{ .housing = housing, .capital = capital, .warehouses = warehouses, .academy = academy })) return false;
                if (payments) |*book| {
                    if (basics.len != 0 and !@import("monthlyBasics.zig").run(basics, book.aid, &m.region, sites, invoices, upkeep, development, recycling, academy, m.next[33], if (m.cycles == 0) m.nutrient else 0, book.loans)) return false;
                    if (!book.register(scratch, review, branches, &m.region, invoices, upkeep)) return false;
                    if (!@import("monthlyCargo.zig").inputs(book.cargo, scratch, review, &m.region, sites, &m.next, development, recycling)) return false;
                } else if (review.len != 0 or branches.len != 0 or basics.len != 0) return false;
                if (residents.len != 0 and !@import("monthlyResidents.zig").run(residents, &m.region, m.household, m.essential, m.durable, upkeep, housing, development)) return false;
                if (ports.len != 0 and !@import("monthlyPorts.zig").run(ports, &m.region, sites, upkeep, &m.next, grade, m.robot_bid)) return false;
                if (population.len != 0) {
                    const census = @import("monthlyPopulation.zig");
                    if (!census.run(population, &m.region, sites, upkeep, residents, renewal)) return false;
                    if (!census.link(population, links, finance)) return false;
                }
                if (links.len != 0 and !@import("monthlyEnvironment.zig").apply(global, links, &m.region, sites, development)) return false;
            } else {
                for (m.sections[5..13]) |length| if (length != 0) return false;
                for (m.sections[14..]) |length| if (length != 0) return false;
            }
        }
    }
    // Every market must validate before any live inventory changes.
    if (cursor != pairs or remaining.len != 0) return false;
    if (tariffs.len != 0 and !@import("monthlyTariff.zig").run(tariffs)) return false;
    if (agreements.len != 0 and !@import("monthlyAgreements.zig").run(agreements, tariffs, scratch)) return false;
    if (payments) |*book| if (!book.close(scratch)) return false;
    if (global.len != 0 and !@import("monthlyEnvironment.zig").run(global)) return false;
    if (finance.len != 0 and !@import("monthlyFinance.zig").run(finance)) return false;
    for (markets[0..count]) |*m| {
        if (m.active == 0 or m.sources[0] == 0) continue;
        const source = @import("state.zig").row;
        const r = &m.region;
        source(m.sources[0]).?.* = r.stock;
        source(m.sources[1]).?[5..].* = m.next[5..].*;
        const cost = source(m.sources[2]).?;
        const embedded = source(m.sources[3]).?;
        const freight = source(m.sources[4]).?;
        for (5..40) |i| {
            if (r.made[i] <= 0 and !(i == 5 and r.emergency_made > 0)) continue;
            cost[i] = r.unit_cost[i];
            embedded[i] = r.embedded[i];
            freight[i] = r.freight[i];
        }
    }
    return true;
}

fn settle(m: *Market) bool {
    const r = &m.region;
    const competition = 1 + 0.018 * @min(m.rivals, 10);
    m.essential = m.household;
    m.total = 0;
    m.durable = -1;
    m.filled = @splat(0);
    var needs: f64 = 0;
    var served: f64 = 0;
    for (5..40) |i| {
        const sold = r.purchased[i];
        const demand = r.orders[i];
        if (demand > 0) {
            if (r.demand.replacements[i] > 0) m.filled[i] = sold / demand;
            if (m.public[i] != 0) {
                const fraction: f64 = if (i >= 34 and i <= 36) 0.1 else 1;
                const actual = r.price[i] * sold * ((fraction * m.public[i]) / demand);
                m.total += actual;
                const account = if (i >= 34) &m.defense else &m.civil;
                account.* = @max(0, account.*) + actual;
            }
        }
        r.stock[i] -= sold;
        r.used[i] += sold;
        if (i == 20) {
            r.inputs[i] += sold;
            m.nutrient = if (m.cycles == 0) sold * r.price[i] else if (m.industry > 0) @min(1, sold / (0.065 * m.industry)) else 0;
        }
        if (i == 5 and m.cycles != 0 and m.unmanned == 0) {
            const reserve = @min(m.reserve, @max(0, demand - sold));
            m.reserve -= reserve;
            m.oxygen = sold + m.returned + reserve;
            m.coverage = if (demand + m.returned > 0) @min(1, m.oxygen / (demand + m.returned)) else 1;
        }
        if (m.domestic[i] != 0 and m.unmanned == 0) {
            const priority = i == 5 or i == 27 or i == 28;
            if (demand > 0) {
                const units = sold * @min(1, m.retail[i] / demand);
                if (i == 32) m.durable = units;
                m.household += units * r.price[i];
                if (priority) m.essential += units * r.price[i];
            }
            const weight: f64 = if (priority) 2 else 1;
            const wanted = m.domestic[i] * m.customers;
            const affordable = if (m.customers != 0) @min(1, m.retail[i] / (wanted * (if (priority) @as(f64, 1) else m.goods))) else 1;
            served += weight * (if (i == 5 and m.cycles != 0 and m.customers != 0) @min(1, m.oxygen / wanted) else affordable * (if (demand > 0) sold / demand else 1));
            needs += weight;
        }
        m.next[i] = pricing.closingPrice(r, i, competition, m.netback[i], m.robot_bid, r.stock[i]);
        if (!(m.next[i] > 0) or !std.math.isFinite(m.next[i])) return false;
    }
    m.renewal = pricing.renewal(r, &m.filled);
    m.welfare = if (needs > 0) std.math.clamp(served / needs, 0, 1) else 1;
    return true;
}

test {
    _ = @import("lotGrade.zig");
    _ = @import("siteAllocation.zig");
    _ = @import("clusterLearning.zig");
    _ = @import("monthlyRenewal.zig");
    _ = @import("monthlyUpkeep.zig");
    _ = @import("monthlyHousing.zig");
    _ = @import("construction.zig");
    _ = @import("monthlyProjects.zig");
    _ = @import("monthlyReclaim.zig");
    _ = @import("monthlyAcademy.zig");
    _ = @import("monthlyInvoices.zig");
    _ = @import("monthlyReview.zig");
    _ = @import("monthlyPayments.zig");
    _ = @import("monthlyBasics.zig");
    _ = @import("monthlyCapital.zig");
    _ = @import("monthlyWorks.zig");
    _ = @import("monthlyTariff.zig");
    _ = @import("monthlyAgreements.zig");
    _ = @import("monthlyCargo.zig");
    _ = @import("factoryAccounts.zig");
    _ = @import("monthlyBranches.zig");
    _ = @import("monthlyResidents.zig");
    _ = @import("monthlyPorts.zig");
    _ = @import("monthlyPopulation.zig");
    _ = @import("monthlyFinance.zig");
    _ = @import("monthlyEnvironment.zig");
}

test "monthly sections cannot read another region's entries" {
    var data: [3]f64 = .{ 10, 20, 30 };
    var remaining: []f64 = &data;
    try std.testing.expectEqualSlices(f64, &.{ 10, 20 }, take(&remaining, 2).?);
    for ([_]f64{ -1, 1.5, std.math.nan(f64), 2 }) |length| {
        try std.testing.expect(take(&remaining, length) == null);
    }
    try std.testing.expectEqualSlices(f64, &.{30}, take(&remaining, 1).?);
    try std.testing.expectEqual(0, remaining.len);
}
