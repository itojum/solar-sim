// A single journal for every firm. Shops, operators, workshops and households
// are indexed by identity: a later owner observes every earlier posting.
const std = @import("std");
const access = @import("companyAccess.zig");
const accounts = @import("companies.zig");
fn count(v: f64, limit: usize) ?usize {
    if (v >= 0 and v <= @as(f64, @floatFromInt(limit)) and @floor(v) == v) return @intFromFloat(v);
    return null;
}
fn number(n: usize) f64 {
    return @floatFromInt(n);
}
fn flag(b: bool) f64 {
    return if (b) 1 else 0;
}
fn take(rest: *[]f64, n: f64, width: usize) ?[]f64 {
    const size = count(n, rest.len / width) orelse return null;
    const part = rest.*[0 .. size * width];
    rest.* = rest.*[part.len..];
    return part;
}
const Firm = extern struct {
    branches: f64,
    sectors: f64,
    home: f64,
    cooperative: f64,
    cash: f64,
    received: f64,
    income: f64,
    capital: f64,
    debt: f64,
    distressed: f64,
    charity: f64,
    interest: f64,
    last_interest: f64,
    captured: f64,
    sales: f64,
    workers: f64,
    net: f64,
    fee: f64,
    fees: f64,
    distributed: f64,
    relief: f64,
    trust: f64,
    score: f64,
    unpaid: f64,
    paid: f64,
    aid: f64,
    supplied: f64,
    missed: f64,
    fulfilled: f64,
    state: f64,
    cursor: f64,
    opening: f64,
    shared: f64,
    operating: f64,
    taxes: f64,
    research: f64,
    specialty: f64,
    charge: f64,
    orbital: f64,
    payout: f64,
    home_closed: f64,
    merged: f64,
    site: access.Site,
};
const Row = extern struct {
    shop: f64,
    employer: f64,
    plot: f64,
    lot: f64,
    sector: f64,
    specialty: f64,
    research: f64,
    workers: f64,
    own_workers: f64,
    cost: f64,
    own_cost: f64,
    household: f64,
    members: f64,
    remitted: f64,
    moved: f64,
    proceeds: f64,
    branch: accounts.Branch,
    site: access.Site,
    item: f64,
    stock: f64,
    target: f64,
    damage: f64,
    food: f64,
    reserve: f64,
    unmanned: f64,
};
const Sector = extern struct { sales: f64, operating: f64 };
const Household = extern struct { population: f64, savings: f64, transfer: f64 };
const Lot = extern struct { units: f64, lines: f64, weight: f64, stopped: f64 };
const Workshop = struct {
    header: *[4]f64,
    lots: []Lot,
    lot: *Lot,
    fn get(data: []f64, r: *Row) ?Workshop {
        var rest = data[count(r.plot, data.len) orelse return null ..];
        if (rest.len < 4) return null;
        const h = rest[0..4];
        rest = rest[4..];
        const lots: []Lot = @ptrCast(take(&rest, h[3], 4) orelse return null);
        if (lots.len == 0) return null;
        const i = count(r.lot, lots.len - 1) orelse return null;
        return .{ .header = h, .lots = lots, .lot = &lots[i] };
    }
    fn refresh(p: Workshop, losses: f64) void {
        p.lot.stopped = flag(losses >= 6);
        var extra: f64 = 0;
        for (p.lots) |l| extra += l.lines;
        if (extra != 0) p.header[1] = 1 + p.header[2];
        const scale = @max(1 + extra, p.header[1]);
        var live: f64 = 0;
        for (p.lots) |*l| {
            if (extra != 0) l.weight = ((scale - extra) * l.units + 10 * l.lines) / scale else l.weight = std.math.nan(f64);
            if (l.stopped == 0) live += if (extra != 0) l.weight else l.units;
        }
        p.header[0] = live / 10;
    }
};
const Ledger = struct {
    cash: []f64,
    plots: []f64,
    households: []Household,
    quarter: bool,
    tax: f64,
    fn post(l: Ledger, shop: f64, employer: f64, amount: f64) bool {
        const a = count(shop, l.cash.len - 1) orelse return false;
        const b = count(employer, l.cash.len - 1) orelse return false;
        if (a > 0) l.cash[a] += amount;
        if (b > 0) l.cash[b] += amount;
        return true;
    }
    fn report(l: Ledger, f: *Firm, rows: []Row, sectors: []Sector) bool {
        for (rows) |*r| {
            const b = r.branch;
            if (r.lot < 0 or b.current == 0) continue;
            const p = Workshop.get(l.plots, r) orelse return false;
            if (sectors.len == 0) return false;
            const s = &sectors[count(r.sector, sectors.len - 1) orelse return false];
            const weight = if (std.math.isNan(p.lot.weight)) p.lot.units else p.lot.weight;
            const share = if (p.lot.stopped != 0 or p.header[0] == 0) 0 else weight / (10 * p.header[0]);
            s.sales += b.sales;
            s.operating += b.result;
            f.sales += b.sales;
            f.operating += b.result;
            f.taxes += if (b.employer != 0) @max(0, b.result) * l.tax else @max(0, b.profit) * l.tax * share;
            f.workers += if (r.own_workers != 0) r.workers else r.workers * share;
            if (r.specialty != 0) f.specialty += b.sales;
            if (r.research != 0) f.research += if (r.own_cost != 0) r.cost else r.cost * share;
        }
        f.charge = f.interest - f.last_interest;
        f.net = f.operating - f.taxes - f.charge;
        return true;
    }
    fn distribute(l: Ledger, f: *Firm, rows: []Row) bool {
        if (f.distressed != 0 or rows.len == 0) return true;
        var total: f64 = 0;
        for (rows) |*r| {
            if (r.branch.losses != 0) return true;
            total += r.remitted;
        }
        const budget = @max(0, f.cash - f.capital * 0.25 - f.debt);
        const base = @min(f.net - f.fee, f.income, budget);
        if (!(base > 0 and total > 0)) return true;
        var aid: f64 = 0;
        for (rows) |*r| {
            if (r.remitted == 0 or r.members == 0 or r.branch.losses >= 6) continue;
            if (r.unmanned != 0 or r.site.abandoned != 0 or r.branch.unpaid != 0 or !(r.damage >= 0.25 or r.food < 0.25 * r.reserve)) continue;
            const k = count(r.household, l.households.len) orelse return false;
            const n = count(r.members, l.households.len - k) orelse return false;
            const groups = l.households[k..][0..n];
            var people: f64 = 0;
            for (groups) |g| people += g.population;
            const amount = base * (r.remitted / total) * f.charity * 0.0005;
            if (!(people > 0 and amount > 0)) continue;
            var left = amount;
            for (groups) |*g| {
                if (!(people > 0)) break;
                if (g.population == 0) continue;
                const payment = left * (g.population / people);
                g.savings += payment;
                g.transfer = (if (std.math.isNan(g.transfer)) @as(f64, 0) else g.transfer) + payment;
                left -= payment;
                people -= g.population;
            }
            aid += amount - left;
        }
        if (aid > 0) {
            f.trust = 1;
            f.aid += aid / (0.05 * base) / 3;
        }
        f.shared = 1;
        f.cash -= aid;
        f.income -= aid;
        f.relief += aid;
        return true;
    }
    fn settle(l: Ledger, f: *Firm, rows: []Row, sectors: []Sector) bool {
        if (f.home_closed != 0 or !f.site.open()) f.home = 0;
        if (f.opening != 0) {
            if (f.captured == 0 and !l.report(f, rows, sectors)) return false;
            f.income = 0;
            if (f.home > 0) {
                f.fee = accounts.assessment(f.sales, f.workers, f.capital, f.cash);
                f.cash -= f.fee;
                f.fees += f.fee;
                f.income -= f.fee;
                if (!l.post(f.home, f.cooperative, f.fee)) return false;
            }
        }
        // On return from a missing title the release is a return of capital.
        f.cash += f.payout;
        var cursor = count(f.cursor, rows.len) orelse return false;
        // A change in ownership also changes the loan and inventory books.
        // Resume immediately before the next branch with the new balances.
        while (cursor > 0) {
            cursor -= 1;
            f.cursor = number(cursor);
            const r = &rows[cursor];
            if (r.lot < 0) {
                f.state = 1;
                return true;
            }
            const p = Workshop.get(l.plots, r) orelse return false;
            const b = &r.branch;
            b.valid = flag(b.current != 0 and b.valid != 0 and r.site.open() and f.merged == 0);
            const essential = r.item == 0 or r.item == 2 or r.item == 3 or r.item == 28;
            b.shortage = flag(essential and r.stock < 0.25 * r.target);
            b.shop.reserves = l.cash[count(r.shop, l.cash.len - 1) orelse return false];
            if (b.employer != 0) b.staff.reserves = l.cash[count(r.employer, l.cash.len - 1) orelse return false];
            b.stopped = p.lot.stopped;
            var input: [42]f64 = undefined;
            input[0..4].* = .{ f.cash, f.received, f.income, f.distressed };
            @as(*accounts.Branch, @ptrCast(&input[4])).* = b.*;
            var out: [16]f64 = undefined;
            if (accounts.settle(&input, &out) != out.len) return false;
            f.cash = out[0];
            f.received = out[1];
            f.income = out[2];
            if (out[3] != 0) {
                f.trust = 1;
                f.unpaid += out[4];
                f.paid += out[5];
                f.supplied += out[6];
            }
            r.moved = out[7];
            if (r.moved != 0 and !l.post(r.shop, r.employer, -out[8])) return false;
            b.due = out[9];
            b.working = out[10];
            b.held = out[11];
            r.remitted = out[12];
            b.losses = out[13];
            if (out[14] != 0) {
                r.proceeds = out[15];
                f.state = 2;
                return true;
            }
            p.refresh(b.losses);
            b.stopped = p.lot.stopped;
        }
        if (rows.len == 0 and f.orbital != 0) {
            f.state = 3;
            return true;
        }
        if (!l.distribute(f, rows)) return false;
        const final = accounts.finish(.{ .cash = f.cash, .debt = f.debt, .capital = f.capital, .active = f.branches, .score = f.score, .paid = f.paid, .unpaid = f.unpaid, .relief = f.aid, .supplied = f.supplied, .missed = f.missed, .fulfilled = f.fulfilled });
        if (l.quarter) {
            f.trust = 1;
            f.score = final[1];
            f.paid = 0;
            f.unpaid = 0;
            f.aid = 0;
            f.supplied = 0;
            f.missed = 0;
            f.fulfilled = 0;
        }
        if (f.home > 0) {
            f.payout = final[0];
            if (!l.post(f.home, f.cooperative, f.payout)) return false;
            f.cash -= f.payout;
            f.distributed += f.payout;
        }
        f.net -= f.fee;
        return true;
    }
};
pub fn close(data: []f64) bool {
    if (data.len < 5) return false;
    var rest = data[5..];
    const l = Ledger{ .cash = take(&rest, data[0], 1) orelse return false, .plots = take(&rest, data[1], 1) orelse return false, .households = @ptrCast(take(&rest, data[2], 3) orelse return false), .quarter = data[3] != 0, .tax = data[4] };
    if (l.cash.len == 0) return false;
    const width = @sizeOf(Firm) / 8;
    while (rest.len != 0) {
        if (rest.len < width) return false;
        const f: *Firm = @ptrCast(rest.ptr);
        rest = rest[width..];
        const rows: []Row = @ptrCast(take(&rest, f.branches, @sizeOf(Row) / 8) orelse return false);
        const sectors: []Sector = @ptrCast(take(&rest, f.sectors, 2) orelse return false);
        if (!l.settle(f, rows, sectors)) return false;
        if (f.state != 0) break;
    }
    return true;
}

test "capture before paying a shared shop, quarter trust, and distribute without a second report" {
    try std.testing.expectEqual(49 * 8, @sizeOf(Firm));
    try std.testing.expectEqual(68 * 8, @sizeOf(Row));
    var data: [5 + 2 + 8 + 49 + 68 + 2]f64 = @splat(0);
    data[0..7].* = .{ 2, 8, 0, 1, 0.2, 0, 10 };
    data[7..15].* = .{ 1, 1, 0, 1, 10, 0, 10, 0 };
    const f: *Firm = @ptrCast(&data[15]);
    f.branches = 1;
    f.sectors = 1;
    f.home = 1;
    f.cash = 300;
    f.capital = 100;
    f.cursor = 1;
    f.opening = 1;
    f.score = 50;
    const r: *Row = @ptrCast(&data[64]);
    r.shop = 1;
    r.branch.current = 1;
    r.branch.valid = 1;
    r.branch.result = 20;
    r.branch.sales = 100;
    r.branch.units = 10;
    r.branch.profit = 20;
    r.branch.staff.payroll = 1;
    r.branch.paid = 1;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(100, f.sales);
    try std.testing.expectEqual(200, f.cash);
    try std.testing.expectEqual(50.15, f.score);
    try std.testing.expectEqual(100, data[132]);
    try std.testing.expect(!close(data[0..133]));
}

const Buyer = extern struct {
    company: f64,
    cash: f64,
    capital: f64,
    debt: f64,
    invested: f64,
    paid: f64,
    changed: f64,
    closed: f64,
    overdue: f64,
    defaulted: f64,
    first: f64,
    branches: f64,
    seller: f64,
    country: f64,
    fn solvent(b: Buyer, losses: []const f64) bool {
        if (b.country == 0 or b.seller != 0) return false;
        if (b.company == 0) return true;
        if (b.closed != 0 or b.overdue != 0 or b.defaulted != 0 or b.branches == 0) return false;
        const start = count(b.first, losses.len) orelse return false;
        const n = count(b.branches, losses.len - start) orelse return false;
        for (losses[start..][0..n]) |v| if (v != 0) return false;
        return true;
    }
};
const Offer = extern struct { buyer: f64, shares: f64, frontier: access.Frontier };
const Depot = extern struct {
    units: f64,
    project: f64,
    reserves: f64,
    arrears: f64,
    construction: f64,
    margin: f64,
    offers: f64,
    winner: f64,
    registered: f64,
    retired: f64,
    governor: f64,
    seller: f64,
    frontier: access.Frontier,
};
pub fn liquidate(data: []f64) bool {
    if (data.len < 5) return false;
    var rest = data[5..];
    const buyers: []Buyer = @ptrCast(take(&rest, data[3], 14) orelse return false);
    const losses = take(&rest, data[4], 1) orelse return false;
    while (rest.len > 0) {
        if (rest.len < 16) return false;
        const p: *Depot = @ptrCast(rest.ptr);
        rest = rest[16..];
        const offers: []Offer = @ptrCast(take(&rest, p.offers, 6) orelse return false);
        p.winner = -1;
        if (p.registered == 0 or p.retired != 0 or p.governor == 0 or p.seller == 0 or !p.frontier.open()) continue;
        const units = p.units;
        const price = if (p.project != 0) (units / 100) * @max(0, p.reserves - p.arrears + @min(p.construction, 12 * @max(0, p.margin))) else units;
        if (!(price > 0 and units > 0 and std.math.isFinite(units))) continue;
        for (offers, 0..) |*offer, i| {
            if (buyers.len == 0) return false;
            const b = &buyers[count(offer.buyer, buyers.len - 1) orelse return false];
            if (!offer.frontier.open() or !b.solvent(losses) or (b.company != 0 and !(offer.shares > 0))) continue;
            const available = if (b.company != 0) @max(0, b.cash - b.capital * 0.25 - b.debt) else b.cash;
            if (!(available >= price)) continue;
            b.cash -= price;
            if (b.company != 0) {
                b.invested += price;
                b.paid += price;
            }
            b.changed = 1;
            data[0] += price;
            data[1] += price;
            data[2] += price;
            offer.shares += units;
            p.winner = number(i);
            break;
        }
    }
    return true;
}
test "orbital resale checks branch losses and carries cash forward across depots" {
    var d = [_]f64{
        0,   0,  0,  2, 1,
        1,   40, 40, 0, 0,
        0,   0,  0,  0, 0,
        0,   1,  0,  1, 0,
        100, 0,  0,  0, 0,
        0,   0,  0,  0, 0,
        0,   0,  1,  0, 20,
        0,   0,  0,  0, 0,
        2,   -1, 1,  0, 1,
        1,   1,  0,  0, 0,
        0,   5,  1,  0, 0,
        0,   1,  0,  1, 0,
        0,   0,  20, 1, 95,
        5,   20, 1,  2, -1,
        1,   0,  1,  1, 1,
        0,   0,  0,  0, 5,
        1,   0,  0,  0, 1,
        0,   1,  0,  0, 0,
    };
    var loss = d;
    loss[33] = 1;
    try std.testing.expect(liquidate(&loss));
    try std.testing.expectEqual(40, loss[6]);
    try std.testing.expectEqual(1, loss[41]);
    try std.testing.expect(liquidate(&d));
    try std.testing.expectEqual(20, d[6]);
    try std.testing.expectEqual(79.6, d[20]);
    try std.testing.expectEqual(1, d[69]);
}
